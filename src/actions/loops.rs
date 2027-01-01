use std::collections::BTreeMap;
use std::time::Duration;

use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{db, lang, str};
use serde::Serialize;
use serde_json::Value;

use crate::actions::answers::{self, Terms};
use crate::actions::budgets::{self, month_start_ms};
use crate::actions::cadence::Cadence;
use crate::actions::cards;
use crate::actions::chats;
use crate::actions::files;
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::plans;
use crate::actions::skills::{self, Field, FieldKind};
use crate::actions::web;
use crate::config::loops::Loops;
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::turn;

/// The model writes this alone when a watched thing did not change.
pub const NOTHING_NEW: &str = "NOTHING_NEW";
const MOST_FAILURES: i64 = 2;
const STUCK_MS: i64 = 60 * 1000;
const MOST_PAGES: usize = 5;
/// Others wait for their runs while the pages of this one open.
const LOOK_FOR: Duration = Duration::from_secs(15);

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Loop {
    #[serde(skip)]
    pub id: i64,
    pub uid: String,
    #[serde(skip)]
    pub workspace_id: i64,
    #[serde(skip)]
    pub user_id: i64,
    /// The pattern for the chats of its runs: the folder, the border and whose words these are.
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
    /// The skill it was made from, whose fields it fills in.
    #[serde(skip)]
    pub skill_id: Option<i64>,
    #[db(json)]
    pub filled: BTreeMap<String, String>,
    #[serde(skip)]
    #[db(json)]
    pub files: Files,
}

/// The files of a task, by the label of the field each was chosen for.
pub type Files = BTreeMap<String, Vec<String>>;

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
    /// Its words came from a skill of another person.
    pub strange: bool,
    /// The chat it was ordered in. The task stays in the folder of that chat, with its rules, memory and border.
    pub from_chat: Option<i64>,
    /// Set when the task is made and never changed.
    pub skill_id: Option<i64>,
    pub filled: BTreeMap<String, String>,
    pub files: Files,
}

/// The first required field of a skill that the task cannot fill.
pub fn lacking<'a>(fields: &'a [Field], filled: &BTreeMap<String, String>, files: &Files) -> Option<&'a Field> {
    fields.iter().filter(|field| field.required).find(|field| {
        let value = filled.get(&field.label).map(|value| value.trim());
        match field.kind {
            FieldKind::File => files.get(&field.label).is_none_or(Vec::is_empty),
            FieldKind::Choice => !value.is_some_and(|value| field.options.iter().any(|option| option.trim() == value)),
            FieldKind::Line | FieldKind::Text => value.is_none_or(str::is_empty),
        }
    })
}

pub fn refuse_lacking(field: Option<&Field>, status: u16) -> laravel::Result<()> {
    if let Some(field) = field {
        laravel::abort!(status, "{}", lang::get!("Fill in “:field”.", field = field.label));
    }

    Ok(())
}

/// The filled fields as the lines a model reads under the task.
pub fn filled_words(filled: &BTreeMap<String, String>) -> String {
    filled
        .iter()
        .filter(|(_, value)| !value.trim().is_empty())
        .map(|(label, value)| format!("{label}: {}", value.trim()))
        .collect::<Vec<_>>()
        .join("\n")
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
    let (filled, attached) = (
        serde_json::to_string(&plan.filled)?,
        serde_json::to_string(&plan.files)?,
    );

    turn::write(async |_| {
        if plan.on {
            plans::check_loops(user_id, None).await?;
        }
        let client_id = format!("loop-{uid}");
        let chat_id = db::query!(
            "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, model_id, web, kind, strange, folder_id, apart, created_at, updated_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {client_id}, {plan.title}, {plan.model_id}, {plan.web}, 'loop', {plan.strange},
               (SELECT folder_id FROM chats WHERE id = {plan.from_chat}),
               coalesce((SELECT apart FROM chats WHERE id = {plan.from_chat}), false), {now}, {now})
             RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        db::query!(
            "INSERT INTO loops (uid, workspace_id, user_id, chat_id, title, prompt, model_id, web, cadence, timezone,
               only_changes, run_limit_nano, month_limit_nano, state, next_at, skill_id, filled, files, created_at, updated_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {chat_id}, {plan.title}, {plan.prompt}, {plan.model_id}, {plan.web},
               {cadence}, {plan.timezone}, {plan.only_changes}, {RUN_LIMIT_NANO}, {MONTH_LIMIT_NANO}, {state},
               {next}, {plan.skill_id}, {filled}, {attached}, {now}, {now})"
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
    let (filled, attached) = (
        serde_json::to_string(&plan.filled)?,
        serde_json::to_string(&plan.files)?,
    );
    let (state, next) = if plan.on { ("on", Some(next)) } else { ("paused", None) };

    turn::write(async |_| {
        if plan.on {
            plans::check_loops(item.user_id, Some(id)).await?;
        }
        db::query!(
            "UPDATE loops SET title = {plan.title}, prompt = {plan.prompt}, model_id = {plan.model_id}, web = {plan.web},
               cadence = {cadence}, timezone = {plan.timezone}, only_changes = {plan.only_changes},
               filled = {filled}, files = {attached}, state = {state}, next_at = {next}, failures = 0, updated_at = {now} WHERE id = {id}"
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

    turn::write(async |_| {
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

async fn month_cost(loop_id: i64) -> laravel::Result<i64> {
    let start = month_start_ms();
    let cost = db::query!(
        "SELECT coalesce(sum(CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END), 0)
         FROM usage_calls WHERE created_at >= {start} AND message_id IN (SELECT message_id FROM loop_runs WHERE loop_id = {loop_id}
           UNION ALL SELECT cut_message_id FROM loop_runs WHERE loop_id = {loop_id})"
    )
    .scalar::<i64>()
    .await?;

    Ok(cost.unwrap_or(0))
}

/// What the run of a loop that writes this answer may still spend. None for the answers a person asked for.
pub async fn left_in_run(answer_id: i64) -> laravel::Result<Option<i64>> {
    let limits: Option<(i64, i64, i64, i64)> = db::query!(
        "SELECT l.run_limit_nano, l.month_limit_nano, l.id, r.id AS run_id FROM loop_runs r JOIN loops l ON l.id = r.loop_id
         WHERE r.message_id = {answer_id}"
    )
    .select_one()
    .await?
    .map(|row| {
        Ok::<_, laravel::Error>((
            row.try_get("run_limit_nano")?,
            row.try_get("month_limit_nano")?,
            row.try_get("id")?,
            row.try_get("run_id")?,
        ))
    })
    .transpose()?;
    let Some((run, month, loop_id, run_id)) = limits else {
        return Ok(None);
    };
    let spent = run_cost(run_id).await?;

    Ok(Some((run - spent).min(month - month_cost(loop_id).await?)))
}

/// Together with the answer a restart has cut off.
async fn run_cost(run_id: i64) -> laravel::Result<i64> {
    let cost = db::query!(
        "SELECT coalesce(sum(CASE u.status WHEN 'settled' THEN u.cost_nano WHEN 'void' THEN 0 ELSE u.hold_nano END), 0)
         FROM loop_runs r JOIN usage_calls u ON u.message_id IN (r.message_id, r.cut_message_id) WHERE r.id = {run_id}"
    )
    .scalar::<i64>()
    .await?;

    Ok(cost.unwrap_or(0))
}

/// Everything the clock does for loops. Called every few seconds by one process.
pub async fn tick() -> laravel::Result<()> {
    close_runs(None).await?;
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
        answer(run_id, false).await?;
    }

    Ok(())
}

/// A run that waits for a decision of its person takes nothing from the server.
async fn at_work() -> laravel::Result<i64> {
    let runs = db::query!(
        "SELECT count(*) FROM loop_runs r WHERE r.status = 'running'
           AND NOT EXISTS (SELECT 1 FROM message_steps s WHERE s.message_id = r.message_id AND s.status = 'asking')"
    )
    .scalar::<i64>()
    .await?;

    Ok(runs.unwrap_or(0))
}

// A run is written down before it starts, so a restart finds it, and its time is unique, so it never starts twice.
async fn claim_due() -> laravel::Result<()> {
    let (now, at_once) = (now_ms(), Loops::current().at_once);
    let due: Vec<Loop> = db::query!(
        "SELECT * FROM loops WHERE state = 'on' AND deleted_at IS NULL AND next_at <= {now} ORDER BY next_at LIMIT {at_once}"
    )
    .select_as()
    .await?;

    for item in due {
        let next = next_after(&item.cadence, &item.timezone, now).ok();
        let (id, due_at) = (item.id, item.next_at);
        let run_id = turn::write(async |_| {
            if at_work().await? >= at_once {
                return Ok(None);
            }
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
            answer(run_id, false).await?;
        }
    }

    Ok(())
}

/// Starts a run in front of the person and gives the chat it writes in.
pub async fn run_now(item: &Loop, rehearsal: bool) -> laravel::Result<String> {
    let (id, now) = (item.id, now_ms());
    // An answer that is ready must not count as a run that still works until the clock comes to it.
    close_runs(Some(id)).await?;
    let started = db::query!(
        "INSERT INTO loop_runs (loop_id, due_at, rehearsal, status, created_at) SELECT {id}, {now}, {rehearsal}, 'running', {now}
         WHERE NOT EXISTS (SELECT 1 FROM loop_runs WHERE loop_id = {id} AND status = 'running')
         ON CONFLICT DO NOTHING RETURNING id"
    )
    .insert_returning_id()
    .await?;
    let run_id = match started {
        Some(run_id) => {
            answer(run_id, true).await?;

            run_id
        }
        // The page may not know about the run that goes on, so it is led to it.
        None => db::query!("SELECT id FROM loop_runs WHERE loop_id = {id} AND status = 'running' AND NOT rehearsal")
            .scalar::<i64>()
            .await?
            .filter(|_| !rehearsal)
            .ok_or_else(|| laravel::abort_with(409, lang::get!("It is already running.")))?,
    };

    let (chat_id, uid, reason): (Option<i64>, Option<String>, Option<String>) = db::query!(
        "SELECT r.chat_id, c.uid, r.reason FROM loop_runs r LEFT JOIN chats c ON c.id = r.chat_id WHERE r.id = {run_id}"
    )
    .select_one_as()
    .await?
    .or_abort(500)?;
    let (Some(chat_id), Some(uid)) = (chat_id, uid) else {
        laravel::abort!(
            409,
            "{}",
            reason.unwrap_or_else(|| lang::get!("It is already running.").to_string())
        );
    };
    reveal(chat_id).await?;

    Ok(uid)
}

/// Puts the chat of a run among the chats of the person.
pub async fn reveal(chat_id: i64) -> laravel::Result<()> {
    let now = now_ms();

    db::query!("UPDATE chats SET kind = 'chat', updated_at = {now} WHERE id = {chat_id} AND kind = 'loop'")
        .update()
        .await?;

    Ok(())
}

async fn answer(run_id: i64, shown: bool) -> laravel::Result<()> {
    if let Err(error) = begin(run_id, shown).await {
        tracing::info!(%error, run_id, "a loop run did not start");
        // Only a refusal speaks to the person; a fault inside stays in the log.
        let refused = error.status().is_client_error();
        let reason = if refused {
            error.to_string()
        } else {
            lang::get!("Something went wrong on our side.").to_string()
        };
        // The faults of the service, its daily limit among them, never turn a task off.
        finish(run_id, "failed", &reason, refused && reason != budgets::at_capacity()).await?;
    }

    Ok(())
}

async fn begin(run_id: i64, shown: bool) -> laravel::Result<()> {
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
    let left_in_month = item.month_limit_nano - month_cost(item.id).await?;
    if left_in_month <= 0 {
        laravel::abort!(409, "{}", lang::get!("The monthly limit of this task is used up."));
    }
    let left = left_in_month.min(item.run_limit_nano - run_cost(run_id).await?);
    if left <= 0 {
        laravel::abort!(
            409,
            "{}",
            lang::get!("This would cost more than one run of a task may spend.")
        );
    }

    if !shown && !rehearsal && pages_are_the_same(&item).await? {
        return finish(run_id, "same", "", true).await;
    }

    let (filled, attached) = fields_for_run(&user, &seat, &item).await?;

    answers::launch(async move {
        turn::write(async |_| {
            let (chat_id, question_id) = place(&item, run_id, shown, &filled, &attached).await?;
            let model = AiModel::pick(item.model_id).await?;
            // The other half of the run is for pictures, searches and further requests.
            let share = if model.uses_tools { 2 } else { 1 };
            let terms = Terms {
                most_nano: Some(left / share),
                kind: "loop",
                rehearsal,
                ..Terms::chat(item.web)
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

/// True when the last run of today learned everything from a few pages and none of them has changed since, so there is
/// nothing to pay a model for. The model is told today's date, so its answer may depend on it: a new day always runs.
/// Anything unclear is for the model.
async fn pages_are_the_same(item: &Loop) -> laravel::Result<bool> {
    if !item.only_changes || item.skill_id.is_some() {
        return Ok(false);
    }
    let (id, since) = (item.id, start_of_today_ms(&item.timezone));
    let last = db::query!(
        "SELECT r.message_id FROM loop_runs r JOIN loops l ON l.id = r.loop_id
         WHERE r.loop_id = {id} AND NOT r.rehearsal AND r.status IN ('done', 'same') AND r.message_id IS NOT NULL
           AND r.created_at >= {since} AND r.created_at >= l.updated_at ORDER BY r.id DESC LIMIT 1"
    )
    .scalar::<i64>()
    .await?;
    let Some(answer_id) = last else {
        return Ok(false);
    };
    let steps: Vec<(String, String, Option<String>)> =
        db::query!("SELECT tool, status, detail FROM message_steps WHERE message_id = {answer_id}")
            .select_as()
            .await?;
    let read_only_pages = steps.iter().all(|(tool, status, detail)| {
        let detail: Value = detail
            .as_deref()
            .and_then(|detail| serde_json::from_str(detail).ok())
            .unwrap_or_default();

        status == "done" && (tool == "read_page" || (tool == cards::TOOL && !cards::has_news(&detail)))
    });
    let pages: Vec<(String, String)> =
        db::query!("SELECT url, text FROM sources WHERE message_id = {answer_id} AND opened_at IS NOT NULL")
            .select_as()
            .await?;
    if !read_only_pages || pages.is_empty() || pages.len() > MOST_PAGES {
        return Ok(false);
    }

    let look = async {
        for (url, text) in &pages {
            match web::read_page(url).await {
                Ok(page) if page.text == *text && !text.trim().is_empty() => {}
                _ => return false,
            }
        }

        true
    };

    Ok(tokio::time::timeout(LOOK_FOR, look).await.unwrap_or(false))
}

/// Midnight of the task's day. If the day cannot be known, nothing is trusted.
fn start_of_today_ms(timezone: &str) -> i64 {
    laravel::now()
        .in_tz(timezone)
        .and_then(|now| now.start_of_day())
        .map_or(i64::MAX, |day| day.timestamp().as_millisecond())
}

#[derive(db::FromRow)]
pub struct Own {
    pub id: i64,
    pub uid: String,
    pub name: String,
}

/// Those of the files that a task of this person may take: their own, and not deleted.
pub async fn own_files(user: &User, files: &Files) -> laravel::Result<Vec<Own>> {
    let user_id = user.id;
    let uids = serde_json::to_string(&files.values().flatten().collect::<Vec<_>>())?;

    db::query!(
        "SELECT id, uid, name FROM files WHERE user_id = {user_id} AND deleted_at IS NULL
           AND uid IN (SELECT json_array_elements_text({uids}::json))"
    )
    .select_as()
    .await
}

/// What the run tells the model about the fields, and the files it reads. A skill that asks for more than the task has
/// stops the run.
async fn fields_for_run(user: &User, seat: &Seat, item: &Loop) -> laravel::Result<(String, Vec<i64>)> {
    let skill = match item.skill_id {
        Some(id) => skills::all(user, seat).await?.into_iter().find(|skill| skill.id == id),
        None => None,
    };
    let own = own_files(user, &item.files).await?;
    let (mut filled, mut files) = (item.filled.clone(), item.files.clone());
    for uids in files.values_mut() {
        uids.retain(|uid| own.iter().any(|file| &file.uid == uid));
    }
    // A skill that is gone leaves the task as it was saved.
    if let Some(skill) = skill {
        refuse_lacking(lacking(&skill.fields, &filled, &files), 409)?;
        let asked = |label: &String, takes_files: bool| {
            skill
                .fields
                .iter()
                .any(|field| &field.label == label && (field.kind == FieldKind::File) == takes_files)
        };
        filled.retain(|label, _| asked(label, false));
        files.retain(|label, _| asked(label, true));
    }

    let mut attached = Vec::new();
    for (label, uids) in &files {
        let chosen: Vec<&Own> = uids
            .iter()
            .filter_map(|uid| own.iter().find(|file| &file.uid == uid))
            .collect();
        // Two fields may hold files of one name, and the model knows each file by its id.
        let names: Vec<String> = chosen
            .iter()
            .map(|file| format!("{} (file {})", file.name, file.uid))
            .collect();
        filled.insert(label.clone(), names.join(", "));
        attached.extend(chosen.iter().map(|file| file.id));
    }

    Ok((filled_words(&filled), attached))
}

/// The chat of a run and the question in it. A run that starts again after a restart keeps both.
async fn place(item: &Loop, run_id: i64, shown: bool, filled: &str, attached: &[i64]) -> laravel::Result<(i64, i64)> {
    let known: Option<(i64, i64)> = db::query!(
        "SELECT m.chat_id, m.id FROM loop_runs r JOIN messages m ON m.chat_id = r.chat_id
         WHERE r.id = {run_id} AND m.role = 'user' ORDER BY m.id LIMIT 1"
    )
    .select_one_as()
    .await?;
    if let Some(known) = known {
        return Ok(known);
    }

    let (uid, now) = (str::ulid().to_string().to_lowercase(), now_ms());
    let client_id = format!("run-{uid}");
    let kind = if shown { "chat" } else { "loop" };
    // The run reads the previous result, and that may repeat the words of strangers.
    let heard_strangers = match previous_chat(item.id).await? {
        Some(chat_id) if item.only_changes => chats::has_strange_words(chat_id).await?,
        _ => false,
    } || !attached.is_empty();
    let chat_id = db::query!(
        "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, model_id, web, kind, strange, heard_strangers, folder_id, apart,
           created_at, updated_at)
         SELECT {uid}, workspace_id, user_id, {client_id}, {item.title}, {item.model_id}, {item.web}, {kind}, strange, {heard_strangers}, folder_id, apart,
           {now}, {now}
         FROM chats WHERE id = {item.chat_id} RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;
    db::query!("UPDATE loop_runs SET chat_id = {chat_id} WHERE id = {run_id}")
        .update()
        .await?;
    let question_id = chats::ask(item.user_id, chat_id, None, &client_id, &item.title).await?;
    let prompt = [item.prompt.as_str(), filled].join("\n\n").trim_end().to_owned();
    db::query!("UPDATE messages SET prompt = {prompt} WHERE id = {question_id}")
        .update()
        .await?;
    // The files stay the task's: a run chat that owned them would take them away with it.
    for &file_id in attached {
        files::attach(question_id, file_id).await?;
    }

    Ok((chat_id, question_id))
}

async fn previous_chat(loop_id: i64) -> laravel::Result<Option<i64>> {
    db::query!(
        "SELECT chat_id FROM loop_runs WHERE loop_id = {loop_id} AND status = 'done' AND NOT rehearsal AND chat_id IS NOT NULL
         ORDER BY id DESC LIMIT 1"
    )
    .scalar::<i64>()
    .await
}

/// What a run of a watching task must know besides the task. A person who starts it by hand wants the whole result.
pub async fn to_compare(chat_id: i64) -> laravel::Result<String> {
    let previous = db::query!(
        "SELECT m.content FROM chats c JOIN loop_runs n ON n.chat_id = c.id JOIN loops l ON l.id = n.loop_id
           JOIN loop_runs r ON r.loop_id = l.id AND r.status = 'done' AND NOT r.rehearsal JOIN messages m ON m.id = r.message_id
         WHERE c.id = {chat_id} AND c.kind = 'loop' AND l.only_changes ORDER BY r.id DESC LIMIT 1"
    )
    .scalar::<String>()
    .await?;
    let Some(previous) = previous else {
        return Ok(String::new());
    };
    let previous: String = previous.chars().take(20_000).collect();

    Ok(format!(
        "\n\n<previous_result>\n{previous}\n</previous_result>\nThis task runs on a schedule. Do it again and compare \
         with the previous result. If nothing that matters has changed, answer with {NOTHING_NEW} and nothing else. \
         Otherwise say what changed first."
    ))
}

#[derive(db::FromRow)]
struct Ended {
    id: i64,
    message_id: i64,
    status: String,
    error_code: Option<String>,
    content: String,
    reason: Option<String>,
    retried: bool,
    locale: String,
}

async fn close_runs(of: Option<i64>) -> laravel::Result<()> {
    let ended: Vec<Ended> = db::query!(
        "SELECT r.id, r.message_id, m.status, m.error_code, m.content, r.reason, coalesce(r.reason = 'retried', false) AS retried, u.locale
         FROM loop_runs r JOIN messages m ON m.id = r.message_id JOIN loops l ON l.id = r.loop_id JOIN users u ON u.id = l.user_id
         WHERE r.status = 'running' AND m.status <> 'streaming'
           AND ({of}::bigint IS NULL OR (r.loop_id = {of} AND m.status <> 'interrupted'))"
    )
    .select_as()
    .await?;

    for run in ended {
        let id = run.id;
        lang::set_locale(&run.locale);
        match run.status.as_str() {
            "done" if run.content.trim().trim_matches(['*', '`', '.']) == NOTHING_NEW => {
                finish(id, "same", "", true).await?
            }
            "done" | "truncated" => finish(id, "done", "", true).await?,
            // The server was restarted in the middle of the answer.
            "interrupted" if !run.retried => {
                let cut = run.message_id;
                let mine = db::query!(
                    "UPDATE loop_runs SET cut_message_id = message_id, message_id = NULL, reason = 'retried'
                     WHERE id = {id} AND message_id = {cut} AND status = 'running'"
                )
                .update()
                .await?;
                if mine > 0 {
                    answer(id, false).await?;
                }
            }
            // The person knows what they did, and it says nothing about the task.
            "stopped" => {
                close(id, "failed", &lang::get!("Stopped by hand."), false).await?;
            }
            status => {
                let code = run.error_code.unwrap_or_default();
                // A provider that fails, limits us or refuses our key says nothing about the task.
                let ours = status == "interrupted"
                    || matches!(
                        code.as_str(),
                        "provider_down" | "rate_limited" | "no_credit" | "key_rejected" | "model_missing"
                    );
                let reason = match code.as_str() {
                    "refused" => lang::get!("The model declined to answer this."),
                    "used_up" => lang::get!("This answer took all it may spend, so it stopped here."),
                    "empty" => run
                        .reason
                        .filter(|_| !run.retried)
                        .unwrap_or_else(|| lang::get!("The model returned nothing.")),
                    _ => lang::get!("The model does not respond. Try again or choose another one."),
                };
                finish(id, "failed", &reason, !ours).await?;
            }
        }
    }

    Ok(())
}

/// Why a tool of the run that writes this answer had no money. The model may say nothing after that.
pub async fn keep_reason(answer_id: i64, refusal: &str) -> laravel::Result<()> {
    db::query!(
        "UPDATE loop_runs SET reason = {refusal} WHERE message_id = {answer_id} AND status = 'running' AND reason IS NULL"
    )
    .update()
    .await?;

    Ok(())
}

#[derive(db::FromRow)]
struct Closed {
    loop_id: i64,
    chat_id: Option<i64>,
    chat_uid: Option<String>,
    /// The person can open the chat: the run asked them something, or they started it.
    shown: bool,
    message_id: Option<i64>,
    rehearsal: bool,
    content: String,
    /// The task was deleted while it worked.
    gone: bool,
}

/// Writes down how a run ended and shows its chat, or takes it away when there is nothing to read in it. A counted end
/// goes to the failures of the task in the same step, so no run starts after the failure that stops it. True when it did.
async fn close(run_id: i64, status: &str, reason: &str, counted: bool) -> laravel::Result<Option<(Closed, bool)>> {
    let now = now_ms();

    turn::write(async |_| {
        let closed = db::query!(
            "UPDATE loop_runs SET status = {status}, reason = nullif({reason}, ''), finished_at = {now}
             WHERE id = {run_id} AND status = 'running'"
        )
        .update()
        .await?;
        if closed == 0 {
            return Ok(None);
        }
        let run: Closed = db::query!(
            "SELECT l.id AS loop_id, r.chat_id, c.uid AS chat_uid, coalesce(c.kind = 'chat', false) AS shown, r.message_id, r.rehearsal, coalesce(m.content, '') AS content,
               l.deleted_at IS NOT NULL AS gone
             FROM loop_runs r JOIN loops l ON l.id = r.loop_id LEFT JOIN chats c ON c.id = r.chat_id
             LEFT JOIN messages m ON m.id = r.message_id WHERE r.id = {run_id}"
        )
        .select_one_as()
        .await?
        .or_abort(500)?;
        let mut stopped = false;
        if counted && !run.rehearsal && !run.gone {
            let (loop_id, failed) = (run.loop_id, status == "failed");
            db::query!("UPDATE loops SET failures = CASE WHEN {failed} THEN failures + 1 ELSE 0 END WHERE id = {loop_id}")
                .update()
                .await?;
            stopped = db::query!(
                "UPDATE loops SET state = 'stopped', next_at = NULL WHERE id = {loop_id} AND failures >= {MOST_FAILURES} AND state = 'on'"
            )
            .update()
            .await?
                > 0;
        }
        let Some(chat_id) = run.chat_id else {
            return Ok(Some((run, stopped)));
        };

        if status == "done" && !run.gone {
            reveal(chat_id).await?;
            if !run.rehearsal {
                archive_older(run.loop_id, chat_id).await?;
            }
        }
        match run.message_id {
            Some(message_id) if status == "same" && run.shown => {
                say_nothing_changed(chat_id, message_id).await?;
            }
            _ => {
                db::query!("UPDATE chats SET deleted_at = {now} WHERE id = {chat_id} AND kind = 'loop'")
                    .update()
                    .await?;
            }
        }

        Ok(Some((run, stopped)))
    })
    .await
}

/// Only the newest result of a task stands among the chats, with those the person made their own.
async fn archive_older(loop_id: i64, chat_id: i64) -> laravel::Result<()> {
    let now = now_ms();

    db::query!(
        "UPDATE chats SET archived_at = {now}
         WHERE id IN (SELECT chat_id FROM loop_runs WHERE loop_id = {loop_id}) AND id <> {chat_id}
           AND archived_at IS NULL AND pinned_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM chat_members g WHERE g.chat_id = chats.id)
           AND NOT EXISTS (SELECT 1 FROM chat_invites i WHERE i.chat_id = chats.id)
           AND NOT EXISTS (SELECT 1 FROM chat_links s WHERE s.chat_id = chats.id)
           AND NOT EXISTS (SELECT 1 FROM queued_questions q WHERE q.chat_id = chats.id)
           AND (SELECT count(*) FROM messages m WHERE m.chat_id = chats.id AND m.role = 'user') < 2"
    )
    .update()
    .await?;

    Ok(())
}

async fn say_nothing_changed(chat_id: i64, message_id: i64) -> laravel::Result<()> {
    let words = lang::get!("Nothing has changed since the previous result.").to_string();
    db::query!("UPDATE messages SET content = {words} WHERE id = {message_id}")
        .update()
        .await?;
    db::query!("DELETE FROM message_search WHERE message_id = {message_id}")
        .delete()
        .await?;
    chats::index(message_id).await?;

    chats::publish_message(chat_id, message_id).await
}

async fn finish(run_id: i64, status: &str, reason: &str, counted: bool) -> laravel::Result<()> {
    let Some((run, stopped)) = close(run_id, status, reason, counted).await? else {
        return Ok(());
    };
    if run.rehearsal || run.gone {
        return Ok(());
    }
    let (loop_id, failed) = (run.loop_id, status == "failed");
    if status == "same" {
        return Ok(());
    }

    let item: Loop = db::query!("SELECT * FROM loops WHERE id = {loop_id}")
        .select_one_as()
        .await?
        .or_abort(500)?;
    let live = laravel::resolve::<Live>().await?;
    if !stopped && run.chat_id.is_some_and(|chat_id| live.is_seen(chat_id, item.user_id)) {
        return Ok(());
    }
    let title = match (failed, stopped) {
        (false, _) => item.title.clone(),
        (true, false) => lang::get!("“:title” did not work this time", title = item.title).to_string(),
        (true, true) => lang::get!("“:title” is stopped after two failures", title = item.title).to_string(),
    };
    let body = if failed { reason.to_owned() } else { plain(&run.content) };
    let link = match run.chat_uid.filter(|_| !failed) {
        Some(uid) => format!("/c/{uid}"),
        None if stopped => format!("/loops/{}", item.uid),
        None => format!("/loops/{}?tab=history", item.uid),
    };

    notices::tell(Notice {
        workspace_id: item.workspace_id,
        user_id: item.user_id,
        kind: Kind::Loop,
        title: &title,
        body: &body,
        link: &link,
        reference: match (failed, stopped) {
            (false, _) => Some(format!("result:{loop_id}")),
            (true, false) => None,
            (true, true) => Some(reference(loop_id)),
        },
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
