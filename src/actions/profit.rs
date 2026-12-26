use laravel::db;
use serde::Serialize;

use crate::actions::plans::{self, percent};
use crate::actions::reports::bounds;

const CENT: i64 = 10_000_000;

#[derive(Serialize, db::FromRow)]
pub struct Line {
    pub plan_id: Option<i64>,
    pub name: String,
    pub people: i64,
    pub received_nano: i64,
    pub fee_nano: i64,
    pub models_nano: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Day {
    pub day: String,
    pub received_nano: i64,
    pub models_nano: i64,
}

#[derive(Serialize)]
pub struct Profit {
    pub month_start: i64,
    pub lines: Vec<Line>,
    pub days: Vec<Day>,
    /// People who have used 80 % of their plan or more.
    pub close: Vec<Close>,
}

#[derive(Serialize)]
pub struct Close {
    pub id: i64,
    pub name: String,
    pub plan: String,
    pub percent: i64,
}

pub async fn month(month: &str) -> laravel::Result<Profit> {
    let (start, end) = bounds(month);

    // shortcut: spending goes to the plan a person has now. Keep the plan in usage_calls if people start to change plans often.
    let lines = db::query!(
        "WITH spent AS (
           SELECT user_id, sum(nano) * (1000 + (SELECT model_fee_permille FROM platform)) / 1000 AS nano FROM spending
           WHERE funding = 'platform_key' AND created_at >= {start} AND created_at < {end} GROUP BY user_id
         ), now AS (SELECT user_id, plan_id FROM subscriptions WHERE state <> 'ended')
         SELECT p.id AS plan_id, p.name, (SELECT count(*) FROM now WHERE plan_id = p.id) AS people,
           (SELECT coalesce(sum(total_cents - tax_cents), 0) * {CENT} FROM payments
            WHERE plan_id = p.id AND created_at >= {start} AND created_at < {end}) AS received_nano,
           (SELECT coalesce(sum(fee_cents), 0) * {CENT} FROM payments
            WHERE plan_id = p.id AND created_at >= {start} AND created_at < {end}) AS fee_nano,
           (SELECT coalesce(sum(nano), 0) FROM spent JOIN now USING (user_id) WHERE plan_id = p.id) AS models_nano
         FROM plans p
         UNION ALL
         SELECT NULL, '', count(*), 0, 0, coalesce(sum(nano), 0) FROM spent WHERE user_id NOT IN (SELECT user_id FROM now)"
    )
    .select_as()
    .await?;
    let days = db::query!(
        "SELECT day, sum(received) AS received_nano, sum(spent) AS models_nano FROM (
           SELECT date(created_at / 1000, 'unixepoch') AS day, (total_cents - tax_cents) * {CENT} AS received, 0 AS spent FROM payments
           WHERE created_at >= {start} AND created_at < {end}
           UNION ALL
           SELECT date(created_at / 1000, 'unixepoch'), 0, nano * (1000 + (SELECT model_fee_permille FROM platform)) / 1000 FROM spending
           WHERE funding = 'platform_key' AND created_at >= {start} AND created_at < {end}
         ) GROUP BY day ORDER BY day"
    )
    .select_as()
    .await?;

    Ok(Profit {
        month_start: start,
        lines,
        days,
        close: close().await?,
    })
}

async fn close() -> laravel::Result<Vec<Close>> {
    let mut close = Vec::new();
    for row in db::query!(
        "SELECT u.id, u.name FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE s.state <> 'ended' AND u.plan_warned >= 80"
    )
    .select()
    .await?
    .iter()
    {
        let id = row.try_get("id")?;
        let standing = plans::standing(id).await?;
        let used = percent(standing.spent_nano, standing.inside_nano);
        if let Some(plan) = standing.plan
            && used >= 80
        {
            close.push(Close {
                id,
                name: row.try_get("name")?,
                plan: plan.name,
                percent: used,
            });
        }
    }

    Ok(close)
}
