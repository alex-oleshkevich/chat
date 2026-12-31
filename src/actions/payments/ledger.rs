use laravel::db;
use laravel::prelude::*;
use laravel::time::Timestamp;

use super::{Gateway, News, Paid, Returned, State, Subscribed};
use crate::actions::plans;
use crate::support::clock::now_ms;

pub async fn take(gateway: Gateway, news: Vec<News>) -> laravel::Result<()> {
    for one in news {
        match one {
            News::Subscribed(news) => subscribed(gateway, news).await?,
            News::Paid(news) => paid(gateway, news).await?,
            News::Returned(news) => returned(news).await?,
        }
    }

    Ok(())
}

#[derive(db::FromRow)]
struct Before {
    source: String,
    outer_id: Option<String>,
    period_start: i64,
    period_end: i64,
    ends: bool,
    occurred_at: i64,
    shift_nano: i64,
    name: String,
    inside_nano: i64,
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

async fn plan_of(id: Option<i64>) -> laravel::Result<Option<plans::Plan>> {
    db::query!("SELECT * FROM plans WHERE id = {id}").select_one_as().await
}

async fn subscribed(gateway: Gateway, news: Subscribed) -> laravel::Result<()> {
    let (outer_id, occurred_at) = (news.id.as_str(), news.occurred_at);
    let user_id = owner(Some(outer_id)).await?.or(news.user_id);
    let (Some(user_id), Some(plan)) = (user_id, plan_of(news.plan_id).await?) else {
        tracing::warn!(%gateway, outer_id, "a subscription matches no account or no plan");
        return Ok(());
    };
    refuse_hidden(&plan, Some(outer_id)).await?;

    let before: Option<Before> = db::query!(
        "SELECT s.source, s.outer_id, s.period_start, s.period_end, s.ends, s.occurred_at, s.shift_nano, p.name, p.inside_nano
         FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.user_id = {user_id} AND s.state <> 'ended'"
    )
    .select_one_as()
    .await?;
    let same = before
        .as_ref()
        .filter(|before| before.outer_id.as_deref() == Some(outer_id));
    let now = now_ms();
    let period = match (news.period, same) {
        (Some(period), _) => period,
        (None, Some(known)) => (known.period_start, known.period_end),
        (None, None) if news.state == State::Ended => (now, now),
        // Nobody has paid for it yet.
        (None, None) => return Ok(()),
    };
    let (start, end) = match news.period {
        Some(_) => paid_period(news.state, period, now, same.map(|before| before.period_start)),
        None => period,
    };
    let shift = same.filter(|before| before.period_start == start).map_or(0, |before| {
        before.shift_nano + shift(before.inside_nano, plan.inside_nano, (start, end), occurred_at)
    });

    // Nobody pays for two plans. When the service does not answer, the letter comes again.
    if let Some(old) = &before
        && same.is_none()
        && news.state != State::Ended
        && !old.ends
        && old.occurred_at <= occurred_at
        && let (Ok(old_gateway), Some(old_id)) = (old.source.parse(), old.outer_id.as_deref())
    {
        super::cancel(old_gateway, old_id).await?;
    }

    let (source, customer, ends) = (gateway.id(), news.customer, news.ends);
    let state = match news.state {
        State::Active => "active",
        State::PastDue => "past_due",
        State::Ended => "ended",
    };
    // No service promises the order of its letters, and an old one must not undo a new one.
    // The end of another, older subscription must not close the one that replaced it.
    let changed = db::query!(
        "INSERT INTO subscriptions (user_id, plan_id, source, state, period_start, period_end, ends, outer_id,
           outer_customer, shift_nano, occurred_at, created_at)
         VALUES ({user_id}, {plan.id}, {source}, {state}, {start}, {end}, {ends}, {outer_id}, {customer}, {shift}, {occurred_at}, {now})
         ON CONFLICT (user_id) DO UPDATE SET plan_id = excluded.plan_id, source = excluded.source, state = excluded.state,
           period_start = excluded.period_start, period_end = excluded.period_end, ends = excluded.ends,
           shift_nano = excluded.shift_nano, cancel_asked = cancel_asked AND outer_id IS excluded.outer_id,
           outer_id = excluded.outer_id, outer_customer = excluded.outer_customer, occurred_at = excluded.occurred_at
         WHERE occurred_at <= excluded.occurred_at AND (outer_id IS excluded.outer_id OR excluded.state <> 'ended')"
    )
    .insert()
    .await?;
    if changed.rows_affected() == 0 {
        return Ok(());
    }

    let what = match (&before, news.state) {
        (Some(_), State::Ended) => "ended",
        (None, State::Active) => "chosen",
        (Some(before), _) if before.name != plan.name => "changed",
        (_, State::PastDue) => "unpaid",
        _ => return Ok(()),
    };

    plans::note(user_id, what, Some(&plan.name)).await
}

async fn paid(gateway: Gateway, news: Paid) -> laravel::Result<()> {
    let Some(user_id) = owner(news.subscription.as_deref()).await?.or(news.user_id) else {
        tracing::warn!(%gateway, payment = news.id, "a payment matches no account");
        return Ok(());
    };
    let plan = plan_of(news.plan_id).await?;
    if let Some(plan) = &plan {
        refuse_hidden(plan, news.subscription.as_deref()).await?;
    }
    let plan_id = plan.map(|plan| plan.id);

    db::query!(
        "INSERT INTO payments (user_id, plan_id, outer_id, total_cents, tax_cents, fee_cents, created_at)
         VALUES ({user_id}, {plan_id}, {news.id}, {news.total_cents}, {news.tax_cents}, {news.fee_cents}, {news.at})
         ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

async fn returned(news: Returned) -> laravel::Result<()> {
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
         WHERE source = {source} AND state <> 'ended' AND ends = 1 AND period_end <= {now} RETURNING user_id"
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
