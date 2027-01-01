use laravel::db;
use laravel::prelude::*;
use laravel::time::Timestamp;

use super::{Gateway, News, Paid, Returned, State, Subscribed};
use crate::actions::plans;
use crate::support::clock::now_ms;
use crate::support::turn;

/// Gives back the subscriptions that lost to another one and still have to be cancelled.
pub async fn take(gateway: Gateway, news: Vec<News>) -> laravel::Result<Vec<Former>> {
    let mut to_cancel = Vec::new();
    for one in news {
        match one {
            News::Subscribed(news) => to_cancel.extend(subscribed(gateway, news).await?),
            News::Paid(news) => paid(gateway, news).await?,
            News::Returned(news) => returned(news).await?,
        }
    }

    Ok(to_cancel)
}

/// A subscription that is not the current one of its owner. One that was replaced never becomes current again, whatever
/// its later letters say. One that is not replaced was cancelled before the letter about its first payment came.
#[derive(db::FromRow)]
pub struct Former {
    pub outer_id: String,
    pub source: String,
    replaced: bool,
    renews: bool,
    occurred_at: i64,
}

impl Former {
    async fn keep(self) -> laravel::Result<Option<Self>> {
        db::query!(
            "INSERT INTO former_subscriptions (outer_id, source, replaced, renews, occurred_at)
             VALUES ({self.outer_id}, {self.source}, {self.replaced}, {self.renews}, {self.occurred_at})
             ON CONFLICT (outer_id) DO UPDATE SET replaced = excluded.replaced, renews = excluded.renews,
               occurred_at = excluded.occurred_at"
        )
        .insert()
        .await?;

        Ok(self.renews.then_some(self))
    }
}

pub async fn to_cancel() -> laravel::Result<Vec<Former>> {
    db::query!("SELECT * FROM former_subscriptions WHERE renews")
        .select_as()
        .await
}

pub async fn cancelled(former: &Former) -> laravel::Result<()> {
    db::query!("UPDATE former_subscriptions SET renews = false WHERE outer_id = {former.outer_id}")
        .update()
        .await?;

    Ok(())
}

#[derive(db::FromRow)]
struct Before {
    source: String,
    state: String,
    outer_id: Option<String>,
    plan_id: i64,
    period_start: i64,
    period_end: i64,
    ends: bool,
    bought_at: i64,
    occurred_at: i64,
    shift_nano: i64,
    name: String,
    inside_nano: i64,
}

impl Before {
    fn replaced(&self) -> Option<Former> {
        Some(Former {
            outer_id: self.outer_id.clone()?,
            source: self.source.clone(),
            replaced: true,
            renews: self.state != "ended" && !self.ends,
            occurred_at: self.occurred_at,
        })
    }
}

#[derive(db::FromRow)]
pub(super) struct Payment {
    pub total_cents: i64,
    pub tax_cents: i64,
    pub rate_permille: i64,
}

pub(super) fn month_before(at: i64) -> Option<i64> {
    let at = Timestamp::from_millisecond(at).ok()?.in_tz("UTC").ok()?;

    Some(at.checked_sub(1.months()).ok()?.timestamp().as_millisecond())
}

/// The period that is paid for. A failed renewal may already name the next one.
fn paid_period(state: State, (start, end): (i64, i64), now: i64, known: Option<i64>) -> (i64, i64) {
    if state != State::PastDue || end <= now {
        return (start, end);
    }

    (
        known
            .filter(|known| *known < start)
            .or_else(|| month_before(start))
            .unwrap_or(start),
        start,
    )
}

/// How the volume of the new plan differs until the next payment. A larger plan is paid for the rest of the period and gives
/// only that part, a smaller one returns no money and leaves the volume that was paid for.
fn shift(from: i64, to: i64, (start, end): (i64, i64), at: i64) -> i64 {
    if to <= from {
        return from - to;
    }
    let (passed, whole) = ((at - start).clamp(0, end - start), (end - start).max(1));

    -i64::try_from(i128::from(to - from) * i128::from(passed) / i128::from(whole)).unwrap_or(0)
}

async fn owner(outer_id: Option<&str>) -> laravel::Result<Option<i64>> {
    db::query!("SELECT user_id FROM subscriptions WHERE outer_id = {outer_id}")
        .scalar()
        .await
}

/// A hidden plan is not sold: only a subscription bought before it was hidden may go on.
async fn refuse_hidden(plan: &plans::Plan, outer_id: Option<&str>) -> laravel::Result<()> {
    if plan.hidden
        && db::query!(
            "SELECT 1 FROM subscriptions WHERE outer_id = {outer_id} AND plan_id = {plan.id} AND state <> 'ended'"
        )
        .scalar::<i64>()
        .await?
        .is_none()
    {
        tracing::error!(outer_id, "a payment for a hidden plan needs reconciliation");
        laravel::abort!(409, "Unexpected payment for a hidden plan");
    }

    Ok(())
}

async fn subscribed(gateway: Gateway, news: Subscribed) -> laravel::Result<Option<Former>> {
    let outer_id = news.id.as_str();
    let Some(user_id) = owner(Some(outer_id)).await?.or(news.user_id) else {
        tracing::warn!(%gateway, outer_id, "a subscription matches no account");
        return Ok(None);
    };

    turn::write(async |_| settle(gateway, user_id, &news).await).await
}

async fn settle(gateway: Gateway, user_id: i64, news: &Subscribed) -> laravel::Result<Option<Former>> {
    let (outer_id, occurred_at, now) = (news.id.as_str(), news.occurred_at, now_ms());
    let as_former = |replaced: bool| Former {
        outer_id: outer_id.to_owned(),
        source: gateway.id().to_owned(),
        replaced,
        renews: matches!(news.state, State::Active | State::PastDue) && !news.ends,
        occurred_at,
    };
    let former: Option<Former> = db::query!("SELECT * FROM former_subscriptions WHERE outer_id = {outer_id}")
        .select_one_as()
        .await?;
    if let Some(former) = former.as_ref().filter(|former| former.replaced) {
        return if former.occurred_at < occurred_at {
            as_former(true).keep().await
        } else {
            Ok(None)
        };
    }

    let row: Option<Before> = db::query!(
        "SELECT s.*, p.name, p.inside_nano FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.user_id = {user_id}"
    )
    .select_one_as()
    .await?;
    let same = row
        .as_ref()
        .filter(|before| before.outer_id.as_deref() == Some(outer_id));
    let gave_up = news.state == State::GaveUp;
    if gave_up && same.is_none_or(|known| known.state == "ended") {
        return Ok(None);
    }
    let Some(plan) = plans::lookup(news.plan_id.or(same.map(|known| known.plan_id))).await? else {
        tracing::warn!(%gateway, outer_id, "a subscription matches no plan");
        return Ok(None);
    };
    refuse_hidden(&plan, Some(outer_id)).await?;

    // No service promises the order of its letters, and an old one must not undo a new one.
    // Two letters about one attempt have the same time, and then the end is the last word.
    let is_old = |known: &&Before| {
        known.occurred_at > occurred_at
            || (known.ends && news.state == State::PastDue && known.occurred_at == occurred_at)
    };
    if let Some(known) = same.filter(is_old) {
        // A later failure or cancellation decides renewal, but cannot take away a paid month.
        if news.settled
            && let Some((start, end)) = news.period
        {
            let end = if known.ends && known.state == "past_due" {
                end.saturating_add(plans::GRACE_MS)
            } else {
                end
            };
            db::query!(
                "UPDATE subscriptions SET state = CASE WHEN state = 'ended' THEN 'active' ELSE state END,
                   period_start = {start}, period_end = {end}, shift_nano = 0
                 WHERE user_id = {user_id} AND period_end < {end}"
            )
            .update()
            .await?;
        }
        return Ok(None);
    }

    let (start, end) = match (news.period, same) {
        (Some(period), Some(known)) if news.ends && period.1 <= known.period_end => {
            (known.period_start, known.period_end)
        }
        (Some(period), _) => paid_period(news.state, period, now, same.map(|known| known.period_start)),
        (None, Some(known)) if gave_up && !known.ends => {
            (known.period_start, known.period_end.saturating_add(plans::GRACE_MS))
        }
        (None, Some(known)) => (known.period_start, known.period_end),
        (None, None) if news.ends => return as_former(false).keep().await,
        // Nobody has paid for it yet.
        (None, None) => return Ok(None),
    };
    let live = row.as_ref().filter(|before| before.state != "ended");
    let bought_at = same.map_or_else(|| news.bought_at.unwrap_or(occurred_at), |known| known.bought_at);
    let mut to_cancel = None;
    if same.is_none() {
        if news.state == State::Ended && row.is_some() {
            return as_former(true).keep().await;
        }
        // Nobody pays for two plans: the one that was bought later stays. A gift gives way to any of them.
        if live.is_some_and(|other| other.outer_id.is_some() && other.bought_at > bought_at) {
            return as_former(true).keep().await;
        }
        if let Some(old) = row.as_ref().and_then(Before::replaced) {
            to_cancel = old.keep().await?;
        }
        db::query!("DELETE FROM former_subscriptions WHERE outer_id = {outer_id}")
            .delete()
            .await?;
    }

    let shift = same.filter(|known| known.period_start == start).map_or(0, |known| {
        known.shift_nano + shift(known.inside_nano, plan.inside_nano, (start, end), occurred_at)
    });
    let (source, customer) = (gateway.id(), news.customer.as_deref());
    let ends = news.ends || gave_up || former.is_some();
    // The cancel that was remembered is the newest letter, so the first one does not undo it when it comes again.
    let occurred_at = former.map_or(occurred_at, |former| former.occurred_at.max(occurred_at));
    // Whoever left while the payment was on its way does not come back to end it.
    let closed = db::query!("SELECT computer_closed FROM users WHERE id = {user_id}")
        .scalar::<bool>()
        .await?
        .unwrap_or(false);
    let state = match news.state {
        State::Active => "active",
        State::PastDue | State::GaveUp => "past_due",
        State::Ended => "ended",
    };
    db::query!(
        "INSERT INTO subscriptions (user_id, plan_id, source, state, period_start, period_end, ends, outer_id,
           outer_customer, shift_nano, bought_at, occurred_at, cancel_asked, created_at)
         VALUES ({user_id}, {plan.id}, {source}, {state}, {start}, {end}, {ends}, {outer_id}, {customer}, {shift},
           {bought_at}, {occurred_at}, {closed}, {now})
         ON CONFLICT (user_id) DO UPDATE SET plan_id = excluded.plan_id, source = excluded.source, state = excluded.state,
           period_start = excluded.period_start, period_end = excluded.period_end, ends = excluded.ends,
           shift_nano = excluded.shift_nano, cancel_asked = excluded.cancel_asked,
           outer_id = excluded.outer_id, outer_customer = excluded.outer_customer, bought_at = excluded.bought_at,
           occurred_at = excluded.occurred_at"
    )
    .insert()
    .await?;

    let what = match (live, news.state) {
        (Some(_), State::Ended) => Some("ended"),
        (None, State::Active) => Some("chosen"),
        (Some(before), _) if before.name != plan.name => Some("changed"),
        (Some(before), _) if before.state == state => None,
        (_, State::PastDue | State::GaveUp) => Some("unpaid"),
        _ => None,
    };
    if let Some(what) = what {
        plans::note(user_id, what, Some(&plan.name)).await?;
    }

    Ok(to_cancel)
}

async fn paid(gateway: Gateway, news: Paid) -> laravel::Result<()> {
    let Some(user_id) = owner(news.subscription.as_deref()).await?.or(news.user_id) else {
        tracing::warn!(%gateway, payment = news.id, "a payment matches no account");
        return Ok(());
    };
    // A subscriber keeps a price the plan has since left.
    let plan = match plans::lookup(news.plan_id).await? {
        Some(plan) => Some(plan),
        None => {
            let id = db::query!("SELECT plan_id FROM subscriptions WHERE outer_id = {news.subscription}")
                .scalar()
                .await?;
            plans::lookup(id).await?
        }
    };
    if let Some(plan) = &plan {
        refuse_hidden(plan, news.subscription.as_deref()).await?;
    }
    let plan_id = plan.map(|plan| plan.id);

    db::query!(
        "INSERT INTO payments (user_id, plan_id, outer_id, total_cents, tax_cents, fee_cents, rate_permille, created_at)
         VALUES ({user_id}, {plan_id}, {news.id}, {news.total_cents}, {news.tax_cents}, {news.fee_cents}, {news.rate_permille}, {news.at})
         ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

/// A letter that came before the letter about the payment is refused, so that it comes again.
pub(super) async fn known_payment(id: &str) -> laravel::Result<Payment> {
    db::query!("SELECT total_cents, tax_cents, rate_permille FROM payments WHERE outer_id = {id}")
        .select_one_as()
        .await?
        .or_abort(409)
}

async fn returned(news: Returned) -> laravel::Result<()> {
    known_payment(&news.payment).await?;
    db::query!(
        "INSERT INTO payments (user_id, plan_id, outer_id, total_cents, tax_cents, fee_cents, created_at)
         SELECT user_id, plan_id, {news.id}, {news.total_cents}, {news.tax_cents}, {news.fee_cents}, {news.at}
         FROM payments WHERE outer_id = {news.payment}
         ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

pub async fn close_finished(gateway: Gateway) -> laravel::Result<()> {
    let (now, source) = (now_ms(), gateway.id());
    let finished: Vec<i64> = db::query!(
        "UPDATE subscriptions SET state = 'ended'
         WHERE source = {source} AND state <> 'ended' AND ends AND period_end <= {now} RETURNING user_id"
    )
    .select()
    .await?
    .iter()
    .map(|row| row.try_get("user_id"))
    .collect::<Result<_, _>>()?;
    for user_id in finished {
        plans::note(user_id, "ended", None).await?;
    }

    Ok(())
}
