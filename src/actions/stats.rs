use laravel::{db, lang};
use serde::Serialize;

use crate::actions::budgets::{self, month_start_ms};
use crate::actions::{crashes, voice};
use crate::support::clock::{DAY_MS, now_ms};

const LITTLE_NANO: i64 = 2_000_000_000;

#[derive(Serialize, db::FromRow)]
pub struct Totals {
    pub paid_accounts: i64,
    pub computer_seconds: i64,
    pub cost_today: i64,
    pub cost_month: i64,
    /// The same part of the month before.
    pub cost_before: i64,
    pub answers_month: i64,
    pub answers_before: i64,
    pub failed_month: i64,
    pub active_day: i64,
    pub active_month: i64,
    pub accounts: i64,
    pub accounts_week: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Day {
    pub day: String,
    pub cost_nano: i64,
    pub answers: i64,
    pub people: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Share {
    /// The account behind the line, when it is a person.
    pub id: Option<i64>,
    pub name: String,
    pub calls: i64,
    pub cost_nano: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Trouble {
    pub name: String,
    pub problem: String,
}

#[derive(Serialize, db::FromRow)]
pub struct Opinion {
    pub name: String,
    pub good: i64,
    pub bad: i64,
    pub wrong: i64,
    pub missed: i64,
    pub long: i64,
}

/// What the resellers counted beside what we wrote down for the same time.
#[derive(Serialize, db::FromRow)]
pub struct Count {
    pub since: i64,
    pub theirs_nano: i64,
    pub ours_nano: i64,
}

#[derive(Serialize)]
pub struct Overview {
    pub totals: Totals,
    pub days: Vec<Day>,
    pub people: Vec<Share>,
    pub models: Vec<Share>,
    pub kinds: Vec<Share>,
    pub opinions: Vec<Opinion>,
    pub troubles: Vec<Trouble>,
    pub balance_nano: Option<i64>,
    pub counts: Option<Count>,
}

pub async fn overview() -> laravel::Result<Overview> {
    let (now, month) = (now_ms(), month_start_ms());
    let day = now - now.rem_euclid(DAY_MS);
    let before = laravel::time::Timestamp::from_millisecond(month - DAY_MS)
        .ok()
        .and_then(|at| at.in_tz("UTC").ok()?.first_of_month().ok()?.start_of_day().ok())
        .map_or(month, |start| start.timestamp().as_millisecond());
    let same = (before + (now - month)).min(month);
    let (week, thirty) = (now - 7 * DAY_MS, day - 29 * DAY_MS);

    let totals: Totals = db::query!(
        "SELECT coalesce(sum(cost_nano) FILTER (WHERE created_at >= {day}), 0) AS cost_today,
           coalesce(sum(cost_nano) FILTER (WHERE created_at >= {month}), 0) AS cost_month,
           coalesce(sum(cost_nano) FILTER (WHERE created_at < {same}), 0) AS cost_before,
           count(*) FILTER (WHERE origin = 'chat' AND created_at >= {month}) AS answers_month,
           count(*) FILTER (WHERE origin = 'chat' AND created_at < {same}) AS answers_before,
           count(*) FILTER (WHERE origin = 'chat' AND created_at >= {month} AND outcome = 'error') AS failed_month,
           count(DISTINCT user_id) FILTER (WHERE created_at >= {day}) AS active_day,
           count(DISTINCT user_id) FILTER (WHERE created_at >= {month}) AS active_month,
           (SELECT count(*) FROM subscriptions WHERE source='paddle' AND state='active' AND period_end>{now}) AS paid_accounts,
           (SELECT coalesce(sum(seconds),0) FROM computer_runs WHERE started_at>={month}) AS computer_seconds,
           (SELECT count(*) FROM users) AS accounts,
           (SELECT count(*) FROM workspaces WHERE created_at >= {week}) AS accounts_week
         FROM all_calls WHERE created_at >= {before}"
    )
    .select_one_as()
    .await?
    .ok_or_else(|| laravel::abort_with(500, "no totals"))?;
    let days = db::query!(
        "SELECT to_char(to_timestamp(created_at / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, coalesce(sum(cost_nano), 0) AS cost_nano,
           count(*) FILTER (WHERE origin = 'chat') AS answers, count(DISTINCT user_id) AS people
         FROM all_calls WHERE created_at >= {thirty} GROUP BY 1 ORDER BY 1"
    )
    .select_as()
    .await?;
    let people = db::query!(
        "SELECT u.id, u.name, count(*) AS calls, coalesce(sum(c.cost_nano), 0) AS cost_nano FROM usage_calls c
         JOIN users u ON u.id = c.user_id WHERE c.created_at >= {month} GROUP BY u.id ORDER BY cost_nano DESC, calls DESC LIMIT 8"
    )
    .select_as()
    .await?;
    let models = db::query!(
        "SELECT CAST(NULL AS INTEGER) AS id, model_name AS name, count(*) AS calls, coalesce(sum(cost_nano), 0) AS cost_nano
         FROM all_calls WHERE created_at >= {month} GROUP BY model_name ORDER BY cost_nano DESC, calls DESC LIMIT 8"
    )
    .select_as()
    .await?;
    let kinds = db::query!(
        "SELECT CAST(NULL AS INTEGER) AS id, kind AS name, count(*) AS calls, coalesce(sum(cost_nano), 0) AS cost_nano
         FROM all_calls WHERE created_at >= {month} GROUP BY kind ORDER BY cost_nano DESC, calls DESC"
    )
    .select_as()
    .await?;
    let opinions = db::query!(
        "SELECT coalesce(m.model_name, '') AS name, count(*) FILTER (WHERE r.good) AS good, count(*) FILTER (WHERE NOT r.good) AS bad,
           count(*) FILTER (WHERE r.reason = 'wrong') AS wrong, count(*) FILTER (WHERE r.reason = 'missed') AS missed,
           count(*) FILTER (WHERE r.reason = 'long') AS long
         FROM ratings r JOIN messages m ON m.id = r.message_id WHERE r.created_at >= {month}
         GROUP BY 1 ORDER BY count(*) DESC LIMIT 8"
    )
    .select_as()
    .await?;
    let mut troubles: Vec<Trouble> = db::query!(
        "SELECT name, problem FROM providers WHERE deleted_at IS NULL AND problem IS NOT NULL
         UNION ALL SELECT name, 'poor' FROM providers WHERE deleted_at IS NULL AND balance_nano < {LITTLE_NANO}
         UNION ALL SELECT name, problem FROM available_models WHERE problem IS NOT NULL AND featured"
    )
    .select_as()
    .await?;
    for trouble in &mut troubles {
        trouble.problem = match trouble.problem.as_str() {
            "poor" => lang::get!(
                "The money of the key is running out. Add money or raise the limit of the key, or models stop answering."
            ),
            "gone" => lang::get!("The provider does not offer it any more."),
            _ => lang::get!("It does not respond."),
        }
        .to_string();
    }
    let (yesterday, failed) = (now - DAY_MS, format!("{}%", voice::FAILED));
    let unheard: Vec<Trouble> = db::query!(
        "SELECT DISTINCT model_name AS name, outcome AS problem FROM usage_calls
         WHERE kind = 'transcription' AND funding <> 'own_key' AND outcome LIKE {failed} AND created_at >= {yesterday} LIMIT 5"
    )
    .select_as()
    .await?;
    troubles.extend(unheard.into_iter().map(|trouble| {
        Trouble {
            problem: lang::get!(
                "Speech was not written down today: :reason",
                reason = trouble.problem.trim_start_matches(voice::FAILED)
            )
            .to_string(),
            ..trouble
        }
    }));
    troubles.extend(crashes::fresh().await?.into_iter().map(|crash| {
        let day = laravel::time::Timestamp::from_millisecond(crash.last_at)
            .map(|at| at.strftime("%d.%m").to_string())
            .unwrap_or_default();
        let place = Some(crash.place).filter(|place| !place.is_empty());
        let words = [Some(crash.error), place].into_iter().flatten().collect::<Vec<_>>();

        Trouble {
            name: lang::get!("The page :page breaks", page = crash.page).to_string(),
            problem: format!("{} · {}× · {day}", words.join(" · "), crash.times),
        }
    }));
    if budgets::day_is_short().await? {
        troubles.push(Trouble {
            name: lang::get!("The limit for a day").to_string(),
            problem: lang::get!("Less than a fifth is left. When it ends, nobody gets answers until tomorrow.")
                .to_string(),
        });
    }
    let balance_nano =
        db::query!("SELECT sum(balance_nano) FROM providers WHERE deleted_at IS NULL AND balance_nano IS NOT NULL")
            .scalar::<Option<i64>>()
            .await?
            .flatten();

    let counts = db::query!(
        "SELECT since, theirs_nano, ours_nano FROM (
           SELECT min(s.since) AS since, sum(s.theirs) AS theirs_nano, sum((
             SELECT coalesce(sum(c.cost_nano), 0) FROM all_calls c
             WHERE c.provider_kind = p.kind AND c.provider_name = p.name AND c.funding <> 'own_key' AND c.status = 'settled'
               AND c.finished_at > s.since AND c.finished_at <= s.until)) AS ours_nano
           FROM (SELECT provider_id, min(counted_at) AS since, max(counted_at) AS until, max(used_nano) - min(used_nano) AS theirs
                 FROM provider_counts WHERE counted_at >= {thirty} GROUP BY provider_id HAVING count(*) > 1) s
           JOIN providers p ON p.id = s.provider_id)
         WHERE since IS NOT NULL"
    )
    .select_one_as()
    .await?;

    Ok(Overview {
        totals,
        days,
        people,
        models,
        kinds,
        opinions,
        troubles,
        balance_nano,
        counts,
    })
}
