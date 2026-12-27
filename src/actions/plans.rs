use std::collections::BTreeMap;

use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{db, lang};
use serde::Serialize;

use crate::actions::notices::{self, Kind, Notice};
use crate::actions::own_keys;
use crate::models::{AiModel, Job, Seat, User};
use crate::support::clock::{DAY_MS, now_ms};

/// How long a plan goes on after an unpaid renewal, while the bank is asked again.
pub const GRACE_MS: i64 = 7 * DAY_MS;
const GIGABYTE: i64 = 1_000_000_000;

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Plan {
    pub id: i64,
    pub name: String,
    pub price_cents: i64,
    pub inside_nano: i64,
    pub files_bytes: i64,
    pub loops: i64,
    pub hidden: bool,
    pub model_ids: String,
    pub computer_hours: i64,
    pub paddle_price: Option<String>,
}

/// What a customer sees of a plan: no word about the money inside.
#[derive(Debug, Serialize)]
pub struct PlanCard {
    pub id: i64,
    pub name: String,
    pub price_cents: i64,
    pub files_gb: i64,
    pub loops: i64,
    pub answers: i64,
    pub pictures: Option<i64>,
    pub paddle_price: Option<String>,
}

#[derive(Clone, Debug, db::FromRow)]
pub struct Subscription {
    pub plan_id: i64,
    pub source: String,
    pub state: String,
    pub period_start: i64,
    pub period_end: i64,
    pub ends: bool,
    pub paddle_id: Option<String>,
    pub paddle_customer: Option<String>,
}

#[derive(db::FromRow)]
pub struct Rules {
    trial_nano: i64,
    trial_files_bytes: i64,
    trial_loops: i64,
    pub own_keys_open: bool,
    own_files_bytes: i64,
    own_loops: i64,
}

/// What a person has now: a plan, the trial or their own keys.
#[derive(Clone, Debug)]
pub struct Standing {
    pub plan: Option<Plan>,
    pub subscription: Option<Subscription>,
    pub own_keys: bool,
    pub inside_nano: i64,
    /// Together with the money set aside for work that is still running.
    pub spent_nano: i64,
    pub settled_nano: i64,
    pub since: i64,
    pub until: Option<i64>,
    pub files_bytes: i64,
    pub loops: i64,
}

impl Standing {
    pub fn left_nano(&self) -> i64 {
        (self.inside_nano - self.settled_nano).max(0)
    }

    pub fn percent(&self) -> i64 {
        percent(self.settled_nano, self.inside_nano)
    }
}

pub fn percent(part: i64, whole: i64) -> i64 {
    match whole {
        ..=0 => 100,
        _ => (i128::from(part) * 100 / i128::from(whole)).clamp(0, 100) as i64,
    }
}

pub async fn allowed_models(user_id: i64) -> laravel::Result<String> {
    let now = now_ms();
    Ok(db::query!(
        "SELECT p.model_ids FROM subscriptions s JOIN plans p ON p.id=s.plan_id
        WHERE s.user_id={user_id} AND s.state <> 'ended' AND (s.source='gift' OR
        s.period_end + CASE WHEN s.ends THEN 0 ELSE {GRACE_MS} END > {now})"
    )
    .scalar::<String>()
    .await?
    .unwrap_or_else(|| "[]".into()))
}

pub async fn all() -> laravel::Result<Vec<Plan>> {
    db::query!("SELECT * FROM plans ORDER BY price_cents").select_as().await
}

pub async fn rules() -> laravel::Result<Rules> {
    db::query!(
        "SELECT trial_nano, trial_files_bytes, trial_loops, own_keys_open, own_files_bytes, own_loops FROM platform"
    )
    .select_one_as()
    .await?
    .or_abort(500)
}

/// A gift renews by itself every month, a paid period only moves when Paddle says so.
fn gift_period(start: i64, now: i64) -> (i64, i64) {
    let after = |months: i64| {
        Timestamp::from_millisecond(start)
            .ok()
            .and_then(|start| start.in_tz("UTC").ok()?.checked_add(months.months()).ok())
            .map_or(i64::MAX, |date| date.timestamp().as_millisecond())
    };
    let mut months = 0;
    while after(months + 1) <= now {
        months += 1;
    }

    (after(months), after(months + 1))
}

pub async fn standing(user_id: i64) -> laravel::Result<Standing> {
    let (now, rules) = (now_ms(), rules().await?);
    let subscription: Option<Subscription> =
        db::query!("SELECT * FROM subscriptions WHERE user_id = {user_id} AND state <> 'ended'")
            .select_one_as()
            .await?;
    let own_keys = rules.own_keys_open && own_keys::any(user_id).await?;

    let mut current = None;
    if let Some(mut subscription) = subscription {
        if subscription.source == "gift" {
            (subscription.period_start, subscription.period_end) = gift_period(subscription.period_start, now);
        }
        let grace = if subscription.ends { 0 } else { GRACE_MS };
        if now < subscription.period_end.saturating_add(grace) {
            let plan_id = subscription.plan_id;
            let plan: Option<Plan> = db::query!("SELECT * FROM plans WHERE id = {plan_id}")
                .select_one_as()
                .await?;
            current = plan.map(|plan| (plan, subscription));
        }
    }

    let since = current
        .as_ref()
        .map_or(0, |(_, subscription)| subscription.period_start);
    let spent = db::query!(
        "SELECT coalesce(sum(nano), 0) FROM spending
         WHERE user_id = {user_id} AND funding = 'platform_key' AND created_at >= {since}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);
    let settled = db::query!(
        "SELECT coalesce(sum(cost_nano), 0) FROM usage_calls
         WHERE user_id = {user_id} AND funding = 'platform_key' AND status = 'settled' AND created_at >= {since}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);
    let extra =
        db::query!("SELECT coalesce(sum(nano), 0) FROM extras WHERE user_id = {user_id} AND created_at >= {since}")
            .scalar::<i64>()
            .await?
            .unwrap_or(0);

    let (inside, files_bytes, loops) = match &current {
        Some((plan, _)) => (plan.inside_nano, plan.files_bytes, plan.loops),
        None if own_keys => (
            rules.trial_nano,
            rules.own_files_bytes.max(rules.trial_files_bytes),
            rules.own_loops.max(rules.trial_loops),
        ),
        None => (rules.trial_nano, rules.trial_files_bytes, rules.trial_loops),
    };
    let (plan, subscription) = current.unzip();

    Ok(Standing {
        until: subscription.as_ref().map(|subscription| subscription.period_end),
        plan,
        subscription,
        own_keys,
        inside_nano: inside + extra,
        spent_nano: spent,
        settled_nano: settled,
        since,
        files_bytes,
        loops,
    })
}

/// About how many ordinary answers or pictures fit into this money.
const TYPICAL_QUESTION: i64 = 2000;
const TYPICAL_ANSWER: i64 = 600;

fn about(money: i64, one: i64) -> i64 {
    let count = money / one.max(1);
    let step = if count >= 1000 { 100 } else { 10 };

    count / step * step
}

pub async fn cards() -> laravel::Result<Vec<PlanCard>> {
    let answer = AiModel::pick(None)
        .await
        .map(|model| (TYPICAL_QUESTION * model.input_pico + TYPICAL_ANSWER * model.output_pico) / 1000)
        .unwrap_or(i64::MAX);
    let picture = AiModel::for_job(Job::Image)
        .await
        .ok()
        .and_then(|model| model.unit_nano);

    Ok(all()
        .await?
        .into_iter()
        .filter(|plan| !plan.hidden)
        .map(|plan| PlanCard {
            answers: about(plan.inside_nano, answer),
            pictures: picture.map(|picture| about(plan.inside_nano, picture)),
            files_gb: plan.files_bytes / GIGABYTE,
            id: plan.id,
            name: plan.name,
            price_cents: plan.price_cents,
            loops: plan.loops,
            paddle_price: plan.paddle_price,
        })
        .collect())
}

pub async fn note(user_id: i64, what: &str, plan_name: Option<&str>) -> laravel::Result<()> {
    let now = now_ms();
    db::query!(
        "INSERT INTO plan_notes (user_id, what, plan_name, created_at) VALUES ({user_id}, {what}, {plan_name}, {now})"
    )
    .insert()
    .await?;

    Ok(())
}

pub async fn give(user_id: i64, plan: &Plan) -> laravel::Result<()> {
    let now = now_ms();
    let end = gift_period(now, now).1;
    let changed = db::query!(
        "INSERT INTO subscriptions (user_id, plan_id, source, state, period_start, period_end, occurred_at, created_at)
         VALUES ({user_id}, {plan.id}, 'gift', 'active', {now}, {end}, {now}, {now})
         ON CONFLICT (user_id) DO UPDATE SET plan_id = excluded.plan_id, source = 'gift', state = 'active',
           period_start = excluded.period_start, period_end = excluded.period_end, ends = 0,
           paddle_id = NULL, occurred_at = excluded.occurred_at
         WHERE subscriptions.source <> 'paddle' OR subscriptions.state = 'ended' RETURNING user_id"
    )
    .scalar::<i64>()
    .await?;
    if changed.is_none() {
        laravel::abort!(
            409,
            "{}",
            lang::get!("This person pays for a plan. End that subscription first.")
        );
    }

    note(user_id, "given", Some(&plan.name)).await
}

pub async fn take_back(user_id: i64) -> laravel::Result<()> {
    let ended = db::query!(
        "UPDATE subscriptions SET state = 'ended' WHERE user_id = {user_id} AND source = 'gift' AND state <> 'ended'"
    )
    .update()
    .await?;
    if ended > 0 {
        note(user_id, "taken_back", None).await?;
    }

    Ok(())
}

pub async fn find(id: i64) -> laravel::Result<Plan> {
    db::query!("SELECT * FROM plans WHERE id = {id}")
        .select_one_as()
        .await?
        .or_abort(404)
}

pub async fn people() -> laravel::Result<BTreeMap<i64, i64>> {
    let mut people = BTreeMap::new();
    for row in
        db::query!("SELECT plan_id, count(*) AS people FROM subscriptions WHERE state <> 'ended' GROUP BY plan_id")
            .select()
            .await?
            .iter()
    {
        people.insert(row.try_get("plan_id")?, row.try_get("people")?);
    }

    Ok(people)
}

pub async fn add(user_id: i64, nano: i64, reason: &str, admin_name: &str) -> laravel::Result<()> {
    let now = now_ms();
    db::query!(
        "INSERT INTO extras (user_id, nano, reason, admin_name, created_at) VALUES ({user_id}, {nano}, {reason}, {admin_name}, {now})"
    )
    .insert()
    .await?;

    Ok(())
}

#[derive(Serialize, db::FromRow)]
pub struct Event {
    pub at: i64,
    pub what: String,
    /// The plan, or the reason of added volume.
    pub plan_name: Option<String>,
    pub nano: Option<i64>,
    pub who: Option<String>,
}

pub async fn history(user_id: i64) -> laravel::Result<Vec<Event>> {
    db::query!(
        "SELECT created_at AS at, what, plan_name, CAST(NULL AS INTEGER) AS nano, CAST(NULL AS TEXT) AS who
           FROM plan_notes WHERE user_id = {user_id}
         UNION ALL SELECT p.created_at, 'payment', plans.name, p.total_cents * 10000000, NULL
           FROM payments p LEFT JOIN plans ON plans.id = p.plan_id WHERE p.user_id = {user_id}
         UNION ALL SELECT created_at, 'extra', reason, nano, admin_name FROM extras WHERE user_id = {user_id}
         ORDER BY at DESC LIMIT 100"
    )
    .select_as()
    .await
}

/// Whether one more loop may work, not counting `except`.
pub async fn check_loops(user_id: i64, except: Option<i64>) -> laravel::Result<()> {
    let working = db::query!("SELECT count(*) FROM loops WHERE user_id = {user_id} AND state = 'on' AND deleted_at IS NULL AND id IS NOT {except}")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);
    let allowed = standing(user_id).await?.loops;
    if working >= allowed {
        laravel::abort!(
            402,
            "{}",
            lang::get!(
                "Your plan runs :count recurring tasks at once. Turn one off or choose a larger plan.",
                count = allowed
            )
        );
    }

    Ok(())
}

pub async fn check_space(user_id: i64, bytes: i64) -> laravel::Result<()> {
    let taken =
        db::query!("SELECT coalesce(sum(bytes), 0) FROM files WHERE user_id = {user_id} AND deleted_at IS NULL")
            .scalar::<i64>()
            .await?
            .unwrap_or(0);
    if taken + bytes > standing(user_id).await?.files_bytes {
        laravel::abort!(
            402,
            "{}",
            lang::get!("There is no room left for files. Delete some or choose a larger plan.")
        );
    }

    Ok(())
}

/// Tells people at 80 and at 95 percent, once for each, so the end of a plan is never a surprise.
pub async fn warn() -> laravel::Result<()> {
    let since = now_ms() - 10 * 60 * 1000;
    let busy: Vec<i64> =
        db::query!("SELECT DISTINCT user_id FROM usage_calls WHERE funding = 'platform_key' AND created_at >= {since}")
            .select()
            .await?
            .iter()
            .map(|row| row.try_get("user_id"))
            .collect::<Result<_, _>>()?;

    for user_id in busy {
        let standing = standing(user_id).await?;
        let used = standing.percent();
        let mark: i64 = match used {
            95.. => 95,
            80.. => 80,
            _ => continue,
        };
        let since = standing.since;
        let first = db::query!(
            "UPDATE users SET plan_warned = {mark}, plan_warned_for = {since}
             WHERE id = {user_id} AND (plan_warned < {mark} OR plan_warned_for <> {since})"
        )
        .update()
        .await?;
        if first == 0 {
            continue;
        }
        let user = User::find_or_fail(user_id).await?;
        lang::set_locale(&user.locale);
        let (title, body) = match (&standing.plan, standing.until) {
            (Some(_), Some(until)) => (
                lang::get!("Your plan is :percent % used", percent = used),
                lang::get!(
                    "It renews on :date. Until then you can move to a larger plan.",
                    date = Timestamp::from_millisecond(until)?.strftime("%Y-%m-%d")
                ),
            ),
            _ => (
                lang::get!("Your trial is :percent % used", percent = used),
                lang::get!("Choose a plan or use your own key, so the work does not stop."),
            ),
        };
        notices::tell(Notice {
            workspace_id: Seat::of(&user).await?.workspace_id,
            user_id,
            kind: Kind::Money,
            title: &title,
            body: &body,
            link: "/plans",
            reference: Some("plan".to_owned()),
            needs: false,
        })
        .await?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gift_renews_every_month() {
        let day = |text: &str| text.parse::<Timestamp>().unwrap().as_millisecond();
        let start = day("2026-01-31T10:00:00Z");

        assert_eq!(gift_period(start, start), (start, day("2026-02-28T10:00:00Z")));
        assert_eq!(
            gift_period(start, day("2026-03-01T00:00:00Z")),
            (day("2026-02-28T10:00:00Z"), day("2026-03-31T10:00:00Z"))
        );
    }

    #[test]
    fn a_plan_is_never_more_than_used_up() {
        assert_eq!((percent(5, 9), percent(20, 9), percent(1, 0)), (55, 100, 100));
    }
}
