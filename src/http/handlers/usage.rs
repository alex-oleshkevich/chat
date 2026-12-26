use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::budgets::month_start_ms;
use crate::models::{Seat, User};

#[derive(Serialize, db::FromRow)]
struct ModelUsage {
    model_name: String,
    provider_name: String,
    answers: i64,
    cost_nano: i64,
    estimated_nano: i64,
}

#[derive(Serialize, db::FromRow)]
struct DayUsage {
    day: String,
    cost_nano: i64,
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let (user_id, workspace_id, start) = (user.id, seat.workspace_id, month_start_ms());

    let models: Vec<ModelUsage> = db::query!(
        "SELECT model_name, provider_name, count(*) AS answers, sum(cost_nano) AS cost_nano,
           coalesce(sum(cost_nano) FILTER (WHERE cost_source = 'estimated'), 0) AS estimated_nano
         FROM usage_calls
         WHERE workspace_id = {workspace_id} AND user_id = {user_id} AND created_at >= {start} AND status = 'settled'
         GROUP BY model_name, provider_name ORDER BY cost_nano DESC"
    )
    .select_as()
    .await?;
    let days: Vec<DayUsage> = db::query!(
        "SELECT date(created_at / 1000, 'unixepoch') AS day, sum(cost_nano) AS cost_nano FROM usage_calls
         WHERE workspace_id = {workspace_id} AND user_id = {user_id} AND created_at >= {start} AND status = 'settled'
         GROUP BY day ORDER BY day"
    )
    .select_as()
    .await?;

    Ok(inertia::render("Usage", props! { models, days, month_start => start }))
}
