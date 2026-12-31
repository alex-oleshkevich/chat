use laravel::{db, lang};

use crate::actions::plans::Plan;
use crate::actions::{own_keys, plans};
use crate::models::{AiModel, User};
use crate::support::clock::{DAY_MS, now_ms};

pub fn month_start_ms() -> i64 {
    laravel::now()
        .in_tz("UTC")
        .and_then(|now| now.first_of_month()?.start_of_day())
        .map_or(0, |day| day.timestamp().as_millisecond())
}

pub struct Room {
    pub nano: i64,
    pub status: u16,
    pub refusal: String,
}

impl Room {
    /// A free model takes no money, only one of the answers of the day.
    pub fn free() -> Self {
        Self {
            nano: 1_000_000,
            status: 402,
            refusal: String::new(),
        }
    }

    /// Why something of this price does not fit. A limit with something left in it is not used up.
    pub fn refusal_of(&self, nano: i64) -> String {
        if self.status == 402 && self.nano > 0 && self.nano < nano {
            lang::get!("This costs more than what is left of your limit.").to_string()
        } else {
            self.refusal.clone()
        }
    }
}

/// What the service may still spend today on everything that goes to its own keys.
pub async fn left_today() -> laravel::Result<i64> {
    let (since, promised) = (now_ms() - DAY_MS, at_cost(promised(None).await?).await?);

    Ok(db::query!(
        "SELECT day_limit_nano - {promised} - (SELECT coalesce(sum(nano), 0) FROM spending
             WHERE funding <> 'own_key' AND created_at >= {since})
           - (SELECT coalesce(sum(coalesce(cost_nano, hold_nano)), 0) FROM model_trials WHERE created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0))
}

/// What running researches may still spend, in our prices.
async fn promised(only_trials_at: Option<i64>) -> laravel::Result<i64> {
    let grace = plans::GRACE_MS;

    Ok(db::query!(
        "SELECT coalesce(sum(r.left_nano), 0) FROM research_reserves r WHERE {only_trials_at} IS NULL
           OR NOT EXISTS (SELECT 1 FROM subscriptions p WHERE p.user_id = r.user_id AND p.state <> 'ended'
             AND (p.source = 'gift' OR p.period_end + CASE WHEN p.ends THEN 0 ELSE {grace} END > {only_trials_at}))"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0))
}

/// The most our price can cost us: nobody knows yet what a promise will be spent on.
async fn at_cost(nano: i64) -> laravel::Result<i64> {
    Ok(nano * 1000 / least_markup().await?)
}

async fn least_markup() -> laravel::Result<i64> {
    Ok(
        db::query!("SELECT max(min(permille), 1) FROM markups WHERE kind IN ('text', 'search')")
            .scalar::<i64>()
            .await?
            .unwrap_or(1000),
    )
}

/// Researches share half of the day, so they cannot stop the usual chats.
async fn left_for_researches() -> laravel::Result<i64> {
    let (since, promised) = (now_ms() - DAY_MS, at_cost(promised(None).await?).await?);

    Ok(db::query!(
        "SELECT day_limit_nano / 2 - {promised} - (SELECT coalesce(sum(CASE status WHEN 'settled' THEN cost_nano
             WHEN 'void' THEN 0 ELSE hold_nano END), 0) FROM usage_calls
           WHERE is_research AND funding <> 'own_key' AND created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0))
}

/// What this person may still spend on a research, in our prices, and the whole volume of their plan.
pub async fn research_room(user: &User) -> laravel::Result<(Room, i64)> {
    let standing = plans::standing(user.id).await?;
    let mut day = left_today().await?.min(left_for_researches().await?);
    if standing.plan.is_none() {
        day = day.min(left_for_trials().await?);
    }
    let day = i64::try_from(i128::from(day) * i128::from(least_markup().await?) / 1000)?;

    Ok((
        narrowest(standing.inside_nano - standing.spent_nano, day, standing.plan),
        standing.inside_nano,
    ))
}

/// What the service may still spend today on understanding texts, which nobody asked for: a tenth of the day.
pub async fn left_for_house() -> laravel::Result<i64> {
    let since = now_ms() - DAY_MS;
    let left = db::query!(
        "SELECT day_limit_nano / 10 - (SELECT coalesce(sum(nano), 0) FROM spending
           WHERE funding = 'house' AND kind = 'embedding' AND created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    Ok(left.min(left_today().await?))
}

/// People without a plan share half of the day, so they cannot take it all from those who pay.
async fn left_for_trials() -> laravel::Result<i64> {
    let (now, grace) = (now_ms(), plans::GRACE_MS);
    let (since, promised) = (now - DAY_MS, at_cost(promised(Some(now)).await?).await?);

    Ok(db::query!(
        "SELECT day_limit_nano / 2 - {promised} - (SELECT coalesce(sum(s.nano), 0) FROM spending s
           WHERE s.funding = 'platform_key' AND s.created_at >= {since}
             AND NOT EXISTS (SELECT 1 FROM subscriptions p WHERE p.user_id = s.user_id AND p.state <> 'ended'
               AND (p.source = 'gift' OR p.period_end + CASE WHEN p.ends THEN 0 ELSE {grace} END > {now}))) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0))
}

/// The day is nearly spent, and then nobody gets answers.
pub async fn day_is_short() -> laravel::Result<bool> {
    let limit = db::query!("SELECT day_limit_nano FROM platform")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

    Ok(left_today().await? < limit / 5)
}

/// What this person may still spend on this model, at cost: what their plan has left, but never more than the service
/// has left for the day.
pub async fn room(user: &User, model: &AiModel, markup: i64) -> laravel::Result<Room> {
    if model.on_own_key {
        let left = match user.own_month_nano {
            Some(stop) => stop - own_keys::month_cost(user.id).await?,
            None => 1_000_000_000_000_000,
        };

        return Ok(Room {
            nano: left,
            status: 402,
            refusal: lang::get!("Your own key has reached the limit you set for a month.").to_string(),
        });
    }

    room_in_plan(user.id, markup).await
}

pub async fn room_in_plan(user_id: i64, markup: i64) -> laravel::Result<Room> {
    let mut day = left_today().await?;
    let standing = plans::standing(user_id).await?;
    if standing.plan.is_none() {
        day = day.min(left_for_trials().await?);
    }
    let left = if standing.is_over() {
        0
    } else {
        (standing.inside_nano - standing.spent_nano) * 1000 / markup
    };

    Ok(narrowest(left, day, standing.plan))
}

/// The refusal of the daily limit of the service, which is nothing the person did.
pub fn at_capacity() -> String {
    lang::get!("The service is at capacity today. Please try again later.").to_string()
}

fn narrowest(left: i64, day: i64, plan: Option<Plan>) -> Room {
    if left > day.max(0) {
        return Room {
            nano: day,
            status: 409,
            refusal: at_capacity(),
        };
    }

    Room {
        nano: left,
        status: 402,
        refusal: match plan {
            Some(plan) => lang::get!("Your :plan plan is used up", plan = plan.name).to_string(),
            None => lang::get!("Your trial is used up").to_string(),
        },
    }
}
