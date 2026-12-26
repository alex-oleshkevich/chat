use laravel::{db, lang};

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

/// What the service may still spend today on everything that goes to its own keys.
pub async fn left_today() -> laravel::Result<i64> {
    let since = now_ms() - DAY_MS;

    Ok(db::query!(
        "SELECT day_limit_nano - (SELECT coalesce(sum(nano), 0) FROM spending
           WHERE funding <> 'own_key' AND created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0))
}

/// What the service may still spend today on understanding texts, which nobody asked for: a tenth of the day.
pub async fn left_for_house() -> laravel::Result<i64> {
    let since = now_ms() - DAY_MS;
    let left = db::query!(
        "SELECT day_limit_nano / 10 - (SELECT coalesce(sum(nano), 0) FROM spending
           WHERE funding = 'house' AND created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    Ok(left.min(left_today().await?))
}

/// What this person may still spend on this model: what their plan has left, but never more than the service has left for the day.
pub async fn room(user: &User, model: &AiModel) -> laravel::Result<Room> {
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

    let day = left_today().await?;
    let standing = plans::standing(user.id).await?;
    let left = standing.inside_nano - standing.spent_nano;
    if left > day {
        return Ok(Room {
            nano: day,
            status: 409,
            refusal: lang::get!("The service is at capacity today. Please try again later.").to_string(),
        });
    }

    Ok(Room {
        nano: left,
        status: 402,
        refusal: match standing.plan {
            Some(plan) => lang::get!("Your :plan plan is used up", plan = plan.name).to_string(),
            None => lang::get!("Your trial is used up").to_string(),
        },
    })
}
