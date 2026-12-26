use laravel::{db, lang};

use crate::models::{Seat, User};
use crate::support::clock::{DAY_MS, now_ms};

pub fn month_start_ms() -> i64 {
    laravel::now()
        .in_tz("UTC")
        .and_then(|now| now.first_of_month()?.start_of_day())
        .map_or(0, |day| day.timestamp().as_millisecond())
}

pub async fn month_cost(workspace_id: i64, user_id: Option<i64>) -> laravel::Result<i64> {
    let start = month_start_ms();

    let cost = db::query!(
        "SELECT coalesce(sum(nano), 0) FROM spending
         WHERE workspace_id = {workspace_id} AND ({user_id} IS NULL OR user_id = {user_id}) AND created_at >= {start}"
    )
    .scalar::<i64>()
    .await?;

    Ok(cost.unwrap_or(0))
}

pub struct Room {
    pub nano: i64,
    pub refusal: String,
}

/// What this person may still spend: the tightest of their own, the workspace's and the service's limits.
pub async fn room(user: &User, seat: &Seat) -> laravel::Result<Room> {
    if user.email_verified_at.is_none() {
        laravel::abort!(409, "{}", lang::get!("Confirm your email first. We sent you a link."));
    }

    let since = now_ms() - DAY_MS;
    let day = db::query!(
        "SELECT day_limit_nano - (SELECT coalesce(sum(nano), 0) FROM spending WHERE created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);
    let mut room = Room {
        nano: day,
        refusal: lang::get!("The service is at capacity today. Please try again later.").to_string(),
    };

    if let Some(limit) = seat.workspace_limit_nano {
        let left = limit - month_cost(seat.workspace_id, None).await?;
        if left < room.nano {
            room.nano = left;
            room.refusal = lang::get!("The workspace budget for this month cannot cover this answer.").to_string();
        }
    }
    if let Some(limit) = seat.month_limit_nano {
        let left = limit - month_cost(seat.workspace_id, Some(user.id)).await?;
        if left < room.nano {
            room.nano = left;
            room.refusal = lang::get!("Your monthly budget cannot cover this answer.").to_string();
        }
    }

    Ok(room)
}
