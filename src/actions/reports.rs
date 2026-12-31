use laravel::{db, lang};
use serde::Serialize;

use crate::actions::budgets::month_start_ms;
use crate::actions::computers;

#[derive(Serialize)]
pub struct Costs {
    pub ai_nano: i64,
    pub machines: Option<computers::MachineCost>,
}

pub async fn costs(user_id: Option<i64>, month: &str) -> laravel::Result<Costs> {
    let (start, end) = bounds(month);
    let ai_nano = db::query!(
        "SELECT coalesce(sum(cost_nano),0) FROM all_calls
         WHERE status='settled' AND funding <> 'own_key' AND kind <> 'computer' AND ({user_id}::bigint IS NULL OR user_id={user_id})
         AND created_at >= {start} AND created_at < {end}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or_default();
    Ok(Costs {
        ai_nano,
        machines: computers::cost(user_id, start, end).await?,
    })
}

#[derive(Serialize, db::FromRow)]
pub struct Line {
    pub who: String,
    pub model_name: String,
    pub kind: String,
    pub calls: i64,
    pub cost_nano: i64,
    pub estimated_nano: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Day {
    pub day: String,
    pub cost_nano: i64,
}

#[derive(Serialize)]
pub struct Report {
    pub month_start: i64,
    pub lines: Vec<Line>,
    pub days: Vec<Day>,
}

/// The first moments of the asked month and of the next one. An unknown month means the current one.
pub fn bounds(month: &str) -> (i64, i64) {
    let start = format!("{month}-01")
        .parse::<laravel::time::civil::Date>()
        .ok()
        .and_then(|day| day.in_tz("UTC").ok())
        .map_or_else(month_start_ms, |day| day.timestamp().as_millisecond());
    let next = laravel::time::Timestamp::from_millisecond(start)
        .ok()
        .and_then(|at| at.in_tz("UTC").ok())
        .and_then(|day| day.checked_add(laravel::time::Span::new().months(1)).ok())
        .map_or(i64::MAX, |day| day.timestamp().as_millisecond());

    (start, next)
}

/// Spending of one month on models; the bill of Fly stands beside it. Without a workspace it covers the whole service, and `who` is then the workspace.
pub async fn month(workspace_id: Option<i64>, user_id: Option<i64>, month: &str) -> laravel::Result<Report> {
    let (start, end) = bounds(month);
    let us = lang::get!("Service").to_string();

    let lines = db::query!(
        "SELECT CASE WHEN {workspace_id}::bigint IS NULL THEN coalesce(w.name, {us}) ELSE u.name END AS who, c.model_name, c.kind, count(*) AS calls,
           sum(c.cost_nano) AS cost_nano,
           coalesce(sum(c.cost_nano) FILTER (WHERE c.cost_source = 'estimated'), 0) AS estimated_nano
         FROM all_calls c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN workspaces w ON w.id = c.workspace_id
         WHERE ({workspace_id}::bigint IS NULL OR c.workspace_id = {workspace_id}) AND ({user_id}::bigint IS NULL OR c.user_id = {user_id})
           AND c.created_at >= {start} AND c.created_at < {end} AND c.status = 'settled' AND c.kind <> 'computer'
         GROUP BY CASE WHEN {workspace_id}::bigint IS NULL THEN c.workspace_id ELSE c.user_id END, who, c.model_name, c.kind
         ORDER BY cost_nano DESC"
    )
    .select_as()
    .await?;
    let days = db::query!(
        "SELECT to_char(to_timestamp(created_at / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, sum(cost_nano) AS cost_nano FROM all_calls
         WHERE ({workspace_id}::bigint IS NULL OR workspace_id = {workspace_id}) AND ({user_id}::bigint IS NULL OR user_id = {user_id})
           AND created_at >= {start} AND created_at < {end} AND status = 'settled' AND kind <> 'computer'
         GROUP BY day ORDER BY day"
    )
    .select_as()
    .await?;

    Ok(Report {
        month_start: start,
        lines,
        days,
    })
}

/// Every paid call of the month, one per line.
pub async fn csv(workspace_id: Option<i64>, month: &str) -> laravel::Result<String> {
    let (start, end) = bounds(month);
    let us = lang::get!("Service").to_string();
    // A name that starts like a formula would run when the file is opened in a spreadsheet.
    let cell = |text: String| {
        let text = if text.starts_with(['=', '+', '-', '@']) {
            format!("'{text}")
        } else {
            text
        };
        format!("\"{}\"", text.replace('"', "\"\""))
    };

    let mut csv = String::from("\u{feff}time,workspace,person,kind,provider,model,dollars,source\n");
    for row in db::query!(
        "SELECT to_char(to_timestamp(c.created_at / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS at, coalesce(w.name, {us}) AS workspace, coalesce(u.name, {us}) AS person,
           c.kind, c.provider_name, c.model_name, (c.cost_nano * 0.000000001)::text AS dollars, coalesce(c.cost_source, '') AS source
         FROM all_calls c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN workspaces w ON w.id = c.workspace_id
         WHERE ({workspace_id}::bigint IS NULL OR c.workspace_id = {workspace_id})
           AND c.created_at >= {start} AND c.created_at < {end} AND c.status = 'settled' AND c.kind <> 'computer' ORDER BY c.id"
    )
    .select()
    .await?
    .iter()
    {
        let mut cells = Vec::new();
        for name in ["at", "workspace", "person", "kind", "provider_name", "model_name", "dollars", "source"] {
            cells.push(cell(row.try_get(name)?));
        }
        csv.push_str(&cells.join(","));
        csv.push('\n');
    }

    Ok(csv)
}
