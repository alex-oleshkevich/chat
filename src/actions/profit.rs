use laravel::db;
use serde::{Deserialize, Serialize};

use crate::actions::plans;
use crate::actions::reports::bounds;

const CENT: i64 = 10_000_000;

#[derive(Serialize, db::FromRow)]
pub struct Line {
    pub plan_id: Option<i64>,
    pub name: String,
    pub people: i64,
    pub received_nano: i64,
    pub fee_nano: i64,
    /// Models with the fee of their provider, and computers.
    pub work_nano: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Work {
    pub kind: String,
    pub quantity: i64,
    pub nano: i64,
}

/// What is paid every month whatever people do: the server, the domain, subscriptions to services.
#[derive(Serialize, Deserialize)]
pub struct Bill {
    pub name: String,
    pub cents: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Day {
    pub day: String,
    pub received_nano: i64,
    pub work_nano: i64,
}

#[derive(Serialize)]
pub struct Profit {
    pub month_start: i64,
    pub lines: Vec<Line>,
    pub works: Vec<Work>,
    pub bills: Vec<Bill>,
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
           SELECT user_id, sum(paid_nano) AS nano FROM all_spending
           WHERE funding <> 'own_key' AND created_at >= {start} AND created_at < {end} GROUP BY user_id
         ), now AS (SELECT user_id, plan_id FROM subscriptions WHERE state <> 'ended')
         SELECT p.id AS plan_id, p.name, (SELECT count(*) FROM now WHERE plan_id = p.id) AS people,
           (SELECT coalesce(sum(total_cents - tax_cents), 0) * {CENT} FROM payments
            WHERE plan_id = p.id AND created_at >= {start} AND created_at < {end}) AS received_nano,
           (SELECT coalesce(sum(fee_cents), 0) * {CENT} FROM payments
            WHERE plan_id = p.id AND created_at >= {start} AND created_at < {end}) AS fee_nano,
           (SELECT coalesce(sum(nano), 0) FROM spent JOIN now USING (user_id) WHERE plan_id = p.id) AS work_nano
         FROM plans p
         UNION ALL
         SELECT NULL, '', count(user_id), 0, 0, coalesce(sum(nano), 0) FROM spent WHERE user_id IS NULL OR user_id NOT IN (SELECT user_id FROM now)"
    )
    .select_as()
    .await?;
    let days = db::query!(
        "SELECT day, sum(received) AS received_nano, sum(spent) AS work_nano FROM (
           SELECT to_char(to_timestamp(created_at / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, (total_cents - tax_cents) * {CENT} AS received, 0 AS spent FROM payments
           WHERE created_at >= {start} AND created_at < {end}
           UNION ALL
           SELECT to_char(to_timestamp(created_at / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 0, paid_nano FROM all_spending
           WHERE funding <> 'own_key' AND created_at >= {start} AND created_at < {end}
         ) GROUP BY day ORDER BY day"
    )
    .select_as()
    .await?;

    let works = db::query!(
        "SELECT kind, sum(paid_nano) AS nano,
           sum((SELECT coalesce(sum(e.quantity), 0) FROM usage_entries e WHERE e.call_id = s.id)) AS quantity
         FROM all_spending s WHERE funding <> 'own_key' AND created_at >= {start} AND created_at < {end}
         GROUP BY kind HAVING sum(paid_nano) > 0 ORDER BY nano DESC"
    )
    .select_as()
    .await?;

    Ok(Profit {
        month_start: start,
        lines,
        works,
        bills: bills(start).await?,
        days,
        close: close().await?,
    })
}

/// A list holds from its month on until another one is saved for a later month.
async fn bills(month_start: i64) -> laravel::Result<Vec<Bill>> {
    let saved = db::query!(
        "SELECT bills FROM monthly_bills WHERE month_start <= {month_start} ORDER BY month_start DESC LIMIT 1"
    )
    .scalar::<String>()
    .await?;

    Ok(saved
        .map(|bills| serde_json::from_str(&bills))
        .transpose()?
        .unwrap_or_default())
}

pub async fn save_bills(month: &str, bills: &[Bill]) -> laravel::Result<()> {
    let (start, _) = bounds(month);
    let bills = serde_json::to_string(bills)?;
    db::query!(
        "INSERT INTO monthly_bills (month_start, bills) VALUES ({start}, {bills})
         ON CONFLICT (month_start) DO UPDATE SET bills = excluded.bills"
    )
    .insert()
    .await?;

    Ok(())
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
        let used = standing.percent();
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
