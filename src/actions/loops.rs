use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{db, lang, str};
use serde::Serialize;

use crate::actions::answers::{self, Terms};
use crate::actions::budgets::{self, month_start_ms};
use crate::actions::cadence::Cadence;
use crate::actions::chats;
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::plans;
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;

/// The model writes this alone when a watched thing did not change.
pub const NOTHING_NEW: &str = "NOTHING_NEW";
const MOST_FAILURES: i64 = 2;
const STUCK_MS: i64 = 60 * 1000;

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Loop {
    #[serde(skip)]
    pub id: i64,
    pub uid: String,
    #[serde(skip)]
    pub workspace_id: i64,
    #[serde(skip)]
    pub user_id: i64,
    #[serde(skip)]
    pub chat_id: i64,
    pub title: String,
    pub prompt: String,
    pub model_id: Option<i64>,
    pub web: bool,
    #[db(json)]
    pub cadence: Cadence,
    pub timezone: String,
    pub only_changes: bool,
    #[serde(skip)]
    pub run_limit_nano: i64,
    #[serde(skip)]
    pub month_limit_nano: i64,
    pub state: String,
    pub next_at: Option<i64>,
    pub failures: i64,
}

/// What a loop may cost when it goes wrong. The person's own limit is usually smaller.
const RUN_LIMIT_NANO: i64 = 300_000_000;
const MONTH_LIMIT_NANO: i64 = 5_000_000_000;

pub struct Plan {
    pub title: String,
    pub prompt: String,
    pub model_id: Option<i64>,
    pub web: bool,
    pub cadence: Cadence,
    pub timezone: String,
    pub only_changes: bool,
    pub on: bool,
    /// The chat it was ordered in. The task stays in the folder of that chat, with its rules, memory and border.
    pub from_chat: Option<i64>,
}

pub async fn find(user: &User, uid: &str) -> laravel::Result<Loop> {
    let user_id = user.id;

    db::query!(
        "SELECT l.* FROM loops l JOIN members s ON s.workspace_id = l.workspace_id AND s.user_id = l.user_id AND s.disabled_at IS NULL
         WHERE l.uid = {uid} AND l.user_id = {user_id} AND l.deleted_at IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

fn next_after(cadence: &Cadence, timezone: &str, now: i64) -> laravel::Result<i64> {
    Timestamp::from_millisecond(now)
        .ok()
        .and_then(|now| cadence.next(now, timezone))
        .map(Timestamp::as_millisecond)
        .ok_or_else(|| laravel::abort_with(422, lang::get!("Check the schedule.")))
}

pub async fn create(user: &User, seat: &Seat, plan: Plan) -> laravel::Result<String> {
    let (uid, now) = (str::ulid().to_string().to_lowercase(), now_ms());
    let next = next_after(&plan.cadence, &plan.timezone, now)?;
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let cadence = serde_json::to_string(&plan.cadence)?;
    let state = if plan.on { "on" } else { "paused" };
    let next = plan.on.then_some(next);

    db::transaction(async |_| {
        if plan.on {
            plans::check_loops(user_id, None).await?;
        }
        let client_id = format!("loop-{uid}");
        let chat_id = db::query!(
            "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, model_id, web, kind, folder_id, apart, created_at, updated_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {client_id}, {plan.title}, {plan.model_id}, {plan.web}, 'loop',
               (SELECT folder_id FROM chats WHERE id = {plan.from_chat}),
               coalesce((SELECT apart FROM chats WHERE id = {plan.from_chat}), 0), {now}, {now})
             RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        db::query!(
            "INSERT INTO loops (uid, workspace_id, user_id, chat_id, title, prompt, model_id, web, cadence, timezone,
               only_changes, run_limit_nano, month_limit_nano, state, next_at, created_at, updated_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {chat_id}, {plan.title}, {plan.prompt}, {plan.model_id}, {plan.web},
               {cadence}, {plan.timezone}, {plan.only_changes}, {RUN_LIMIT_NANO}, {MONTH_LIMIT_NANO}, {state},
               {next}, {now}, {now})"
        )
        .insert()
        .await?;

        Ok(())
    })
    .await?;

    Ok(uid)
}

pub async fn change(item: &Loop, plan: Plan) -> laravel::Result<()> {
    let (id, chat_id, now) = (item.id, item.chat_id, now_ms());
    let next = next_after(&plan.cadence, &plan.timezone, now)?;
    let cadence = serde_json::to_string(&plan.cadence)?;
    let (state, next) = if plan.on { ("on", Some(next)) } else { ("paused", None) };

    db::transaction(async |_| {
        if plan.on {
            plans::check_loops(item.user_id, Some(id)).await?;
        }
        db::query!(
            "UPDATE loops SET title = {plan.title}, prompt = {plan.prompt}, model_id = {plan.model_id}, web = {plan.web},
               cadence = {cadence}, timezone = {plan.timezone}, only_changes = {plan.only_changes},
               state = {state}, next_at = {next}, failures = 0, updated_at = {now} WHERE id = {id}"
        )
        .update()
        .await?;
        db::query!("UPDATE chats SET title = {plan.title} WHERE id = {chat_id}")
            .update()
            .await?;

        Ok(())
    })
    .await?;
    notices::done(&reference(id)).await
}

fn reference(loop_id: i64) -> String {
    format!("loop:{loop_id}")
}

pub async fn turn(item: &Loop, on: bool) -> laravel::Result<()> {
    let (id, now) = (item.id, now_ms());
    let next = if on {
        Some(next_after(&item.cadence, &item.timezone, now)?)
    } else {
        None
    };
    let state = if on { "on" } else { "paused" };

    db::transaction(async |_| {
        if on {
            plans::check_loops(item.user_id, Some(id)).await?;
        }
        db::query!(
            "UPDATE loops SET state = {state}, next_at = {next}, failures = 0, updated_at = {now} WHERE id = {id}"
        )
        .update()
        .await?;

        Ok(())
    })
    .await?;
    notices::done(&reference(id)).await
}

async fn month_cost(chat_id: i64) -> laravel::Result<i64> {
    let start = month_start_ms();
    let cost = db::query!(
        "SELECT coalesce(sum(CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END), 0)
         FROM usage_calls WHERE chat_id = {chat_id} AND created_at >= {start}"
    )
    .scalar::<i64>()
    .await?;

    Ok(cost.unwrap_or(0))
}

/// What the run of a loop that writes this answer may still spend. None for the answers a person asked for.
pub async fn left_in_run(answer_id: i64) -> laravel::Result<Option<i64>> {
    let limits: Option<(i64, i64, i64)> = db::query!(
        "SELECT l.run_limit_nano, l.month_limit_nano, l.chat_id FROM loop_runs r JOIN loops l ON l.id = r.loop_id
         WHERE r.message_id = {answer_id}"
    )
    .select_one()
    .await?
    .map(|row| {
        Ok::<_, laravel::Error>((
            row.try_get("run_limit_nano")?,
            row.try_get("month_limit_nano")?,
            row.try_get("chat_id")?,
        ))
    })
    .transpose()?;
    let Some((run, month, chat_id)) = limits else {
        return Ok(None);
    };
    let spent = db::query!(
        "SELECT coalesce(sum(CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END), 0)
         FROM usage_calls WHERE message_id = {answer_id}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    Ok(Some((run - spent).min(month - month_cost(chat_id).await?)))
}

/// Everything the clock does for loops. Called every few seconds by one process.
pub async fn tick() -> laravel::Result<()> {
    close_runs().await?;
    claim_due().await?;
    let stuck = now_ms() - STUCK_MS;
    let waiting: Vec<i64> =
        db::query!("SELECT id FROM loop_runs WHERE status = 'running' AND message_id IS NULL AND created_at < {stuck}")
            .select()
            .await?
            .iter()
            .map(|row| row.try_get("id"))
            .collect::<Result<_, _>>()?;
    for run_id in waiting {
        answer(run_id).await?;
    }

    Ok(())
}

// A run is written down before it starts, so a restart finds it, and its time is unique, so it never starts twice.
async fn claim_due() -> laravel::Result<()> {
    let now = now_ms();
    let due: Vec<Loop> = db::query!(
        "SELECT * FROM loops WHERE state = 'on' AND deleted_at IS NULL AND next_at <= {now} ORDER BY next_at LIMIT 20"
    )
    .select_as()
    .await?;

    for item in due {
        let next = next_after(&item.cadence, &item.timezone, now).ok();
        let (id, due_at) = (item.id, item.next_at);
        let run_id = db::transaction(async |_| {
            let moved = db::query!("UPDATE loops SET next_at = {next} WHERE id = {id} AND next_at = {due_at}")
                .update()
                .await?;
            if moved == 0 {
                return Ok(None);
            }

            db::query!(
                "INSERT INTO loop_runs (loop_id, due_at, status, created_at) SELECT {id}, {due_at}, 'running', {now}
                 WHERE NOT EXISTS (SELECT 1 FROM loop_runs WHERE loop_id = {id} AND status = 'running')
                 ON CONFLICT DO NOTHING RETURNING id"
            )
            .insert_returning_id()
            .await
        })
        .await?;
        if let Some(run_id) = run_id {
            answer(run_id).await?;
        }
    }

    Ok(())
}

pub async fn run_now(item: &Loop, rehearsal: bool) -> laravel::Result<i64> {
    let (id, now) = (item.id, now_ms());
    let started = db::query!(
        "INSERT INTO loop_runs (loop_id, due_at, rehearsal, status, created_at) SELECT {id}, {now}, {rehearsal}, 'running', {now}
         WHERE NOT EXISTS (SELECT 1 FROM loop_runs WHERE loop_id = {id} AND status = 'running')
         ON CONFLICT DO NOTHING RETURNING id"
    )
    .insert_returning_id()
    .await?;
    if let Some(run_id) = started {
        answer(run_id).await?;

        return Ok(run_id);
    }

    // The page may not know about the run that goes on, so it is led to it.
    let real = db::query!("SELECT id FROM loop_runs WHERE loop_id = {id} AND status = 'running' AND rehearsal = 0")
        .scalar::<i64>()
        .await?;
    match real {
        Some(run_id) if !rehearsal => Ok(run_id),
        _ => laravel::abort!(409, "{}", lang::get!("It is already running.")),
    }
}

async fn answer(run_id: i64) -> laravel::Result<()> {
    if let Err(error) = begin(run_id).await {
        tracing::info!(%error, run_id, "a loop run did not start");
        // Only a refusal speaks to the person; a fault inside stays in the log.
        let reason = if error.status().is_client_error() {
            error.to_string()
        } else {
            lang::get!("Something went wrong on our side.").to_string()
        };
        finish(run_id, "failed", &reason).await?;
    }

    Ok(())
}

async fn begin(run_id: i64) -> laravel::Result<()> {
    let item: Loop = db::query!("SELECT l.* FROM loops l JOIN loop_runs r ON r.loop_id = l.id WHERE r.id = {run_id}")
        .select_one_as()
        .await?
        .or_abort(404)?;
    let rehearsal = db::query!("SELECT rehearsal FROM loop_runs WHERE id = {run_id}")
        .scalar::<bool>()
        .await?
        .unwrap_or(false);
    let user = User::find_or_fail(item.user_id).await?;
    lang::set_locale(&user.locale);
    if user.blocked_at.is_some() {
        laravel::abort!(409, "{}", lang::get!("This account is blocked. Write to support."));
    }
    let seat = Seat::in_workspace(&user, item.workspace_id).await?;
    let left = item.month_limit_nano - month_cost(item.chat_id).await?;
    if left <= 0 {
        laravel::abort!(409, "{}", lang::get!("The monthly limit of this task is used up."));
    }
    let question = question(&item).await?;

    answers::launch(async move {
        db::transaction(async |_| {
            let chat_id = item.chat_id;
            let question_id =
                chats::ask(user.id, chat_id, None, &format!("run-{run_id}-{}", now_ms()), &question).await?;
            let model = AiModel::pick(item.model_id).await?;
            // The other half of the run is for pictures, searches and further requests.
            let share = if model.uses_tools { 2 } else { 1 };
            let terms = Terms {
                web: item.web,
                most_nano: Some(item.run_limit_nano.min(left) / share),
                kind: "loop",
                aloud: false,
                rehearsal,
            };
            let run = answers::begin(&user, &seat, chat_id, question_id, model, terms).await?;
            let answer_id = run.answer_id();
            db::query!("UPDATE loop_runs SET message_id = {answer_id} WHERE id = {run_id} AND message_id IS NULL")
                .update()
                .await?;

            Ok(((), Some(run)))
        })
        .await
    })
    .await
}

async fn question(item: &Loop) -> laravel::Result<String> {
    let loop_id = item.id;
    let mut text = item.prompt.clone();
    if !item.only_changes {
        return Ok(text);
    }

    let previous = db::query!(
        "SELECT m.content FROM loop_runs r JOIN messages m ON m.id = r.message_id
         WHERE r.loop_id = {loop_id} AND r.status = 'done' AND r.rehearsal = 0 ORDER BY r.id DESC LIMIT 1"
    )
    .scalar::<String>()
    .await?;
    if let Some(previous) = previous {
        let previous: String = previous.chars().take(20_000).collect();
        text.push_str(&format!(
            "\n\n<previous_result>\n{previous}\n</previous_result>\nThis task runs on a schedule. Do it again and compare \
             with the previous result. If nothing that matters has changed, answer with {NOTHING_NEW} and nothing else. \
             Otherwise say what changed first."
        ));
    }

    Ok(text)
}

#[derive(db::FromRow)]
struct Ended {
    id: i64,
    user_id: i64,
    message_id: i64,
    status: String,
    error_code: Option<String>,
    content: String,
    retried: bool,
    locale: String,
}

async fn close_runs() -> laravel::Result<()> {
    let ended: Vec<Ended> = db::query!(
        "SELECT r.id, l.user_id, m.id AS message_id, m.status, m.error_code, m.content, coalesce(r.reason = 'retried', 0) AS retried, u.locale
         FROM loop_runs r JOIN messages m ON m.id = r.message_id JOIN loops l ON l.id = r.loop_id JOIN users u ON u.id = l.user_id
         WHERE r.status = 'running' AND m.status <> 'streaming'"
    )
    .select_as()
    .await?;

    for run in ended {
        let id = run.id;
        lang::set_locale(&run.locale);
        match run.status.as_str() {
            "done" if run.content.trim().trim_matches(['*', '`', '.']) == NOTHING_NEW => finish(id, "same", "").await?,
            "done" | "truncated" => finish(id, "done", "").await?,
            // The server was restarted in the middle of the answer.
            "interrupted" if !run.retried => {
                db::query!("UPDATE loop_runs SET message_id = NULL, reason = 'retried' WHERE id = {id}")
                    .update()
                    .await?;
                answer(id).await?;
            }
            "stopped" => finish(id, "failed", &lang::get!("Stopped by hand.")).await?,
            _ => {
                let code = run.error_code.unwrap_or_default();
                let reason = match code.as_str() {
                    "refused" => lang::get!("The model declined to answer this."),
                    "used_up" => lang::get!("This answer took all it may spend, so it stopped here."),
                    "empty" => match refused_for_money(run.user_id, run.message_id).await? {
                        Some(refusal) => refusal,
                        None => lang::get!("The model returned nothing."),
                    },
                    _ => lang::get!("The model does not respond. Try again or choose another one."),
                };
                finish(id, "failed", &reason).await?;
            }
        }
    }

    Ok(())
}

/// Why the tools of a run had no money, in the words they were refused with.
async fn refused_for_money(user_id: i64, message_id: i64) -> laravel::Result<Option<String>> {
    let user = User::find_or_fail(user_id).await?;
    let Ok(model) = AiModel::pick(None).await else {
        return Ok(None);
    };
    let refusal = budgets::room(&user, &model, 1000).await?.refusal;
    let too_dear = budgets::too_dear();

    db::query!(
        "SELECT detail ->> 'output' FROM message_steps
         WHERE message_id = {message_id} AND status = 'failed' AND detail ->> 'output' IN ({refusal}, {too_dear}) LIMIT 1"
    )
    .scalar::<String>()
    .await
}

async fn finish(run_id: i64, status: &str, reason: &str) -> laravel::Result<()> {
    let now = now_ms();
    let closed = db::query!(
        "UPDATE loop_runs SET status = {status}, reason = nullif({reason}, ''), finished_at = {now}
         WHERE id = {run_id} AND status = 'running'"
    )
    .update()
    .await?;
    if closed == 0 {
        return Ok(());
    }

    let row = db::query!(
        "SELECT r.rehearsal, coalesce(m.content, '') AS content, l.id AS loop_id FROM loop_runs r JOIN loops l ON l.id = r.loop_id
         LEFT JOIN messages m ON m.id = r.message_id WHERE r.id = {run_id}"
    )
    .select_one()
    .await?
    .or_abort(500)?;
    let (rehearsal, content, loop_id): (bool, String, i64) = (
        row.try_get("rehearsal")?,
        row.try_get("content")?,
        row.try_get("loop_id")?,
    );
    if rehearsal {
        return Ok(());
    }
    let failed = status == "failed";
    db::query!("UPDATE loops SET failures = CASE WHEN {failed} THEN failures + 1 ELSE 0 END WHERE id = {loop_id}")
        .update()
        .await?;
    let stopped = db::query!(
        "UPDATE loops SET state = 'stopped', next_at = NULL WHERE id = {loop_id} AND failures >= {MOST_FAILURES} AND state = 'on'"
    )
    .update()
    .await?
        > 0;
    if status == "same" {
        return Ok(());
    }

    let item: Loop = db::query!("SELECT * FROM loops WHERE id = {loop_id}")
        .select_one_as()
        .await?
        .or_abort(500)?;
    let title = match (failed, stopped) {
        (false, _) => item.title.clone(),
        (true, false) => lang::get!("“:title” did not work this time", title = item.title).to_string(),
        (true, true) => lang::get!("“:title” is stopped after two failures", title = item.title).to_string(),
    };
    let body = if failed { reason.to_owned() } else { plain(&content) };

    notices::tell(Notice {
        workspace_id: item.workspace_id,
        user_id: item.user_id,
        kind: Kind::Loop,
        title: &title,
        body: &body,
        link: &format!("/loops/{}?run={run_id}", item.uid),
        reference: stopped.then(|| reference(item.id)),
        needs: stopped,
    })
    .await
}

/// The first words of a result, for a list.
pub fn gist(markdown: &str) -> String {
    let sentences: Vec<&str> = markdown
        .lines()
        .filter(|line| !line.trim_start().starts_with(['#', '|']))
        .collect();
    let text = match plain(&sentences.join("\n")) {
        text if text.is_empty() => plain(markdown),
        text => text,
    };

    without_sources(&text).chars().take(200).collect()
}

fn without_sources(text: &str) -> String {
    let mut parts = text.split('[');
    let mut clean = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        match part.split_once(']') {
            Some((number, rest)) if !number.is_empty() && number.chars().all(|sign| sign.is_ascii_digit()) => {
                clean.truncate(clean.trim_end().len());
                clean.push_str(rest);
            }
            _ => {
                clean.push('[');
                clean.push_str(part);
            }
        }
    }

    clean
}

fn plain(markdown: &str) -> String {
    use pulldown_cmark::{Event, Parser, TagEnd};

    let mut text = String::new();
    for event in Parser::new(markdown) {
        match event {
            Event::Text(part) | Event::Code(part) => text.push_str(&part),
            Event::SoftBreak
            | Event::HardBreak
            | Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::TableCell | TagEnd::CodeBlock,
            ) if !text.ends_with(' ') => text.push(' '),
            _ => {}
        }
        if text.len() > 600 {
            break;
        }
    }

    text.trim().to_owned()
}

#[cfg(test)]
mod tests {
    use super::gist;

    #[test]
    fn a_gist_is_the_first_words_without_headings_tables_and_sources() {
        let result = "## Rates\n\nThe euro is **4.21** [1][2]. See [notes].\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";

        assert_eq!(gist(result), "The euro is 4.21. See [notes].");
        assert_eq!(gist("# Only a title"), "Only a title");
    }
}
