use std::pin::Pin;

use laravel::{db, lang, task};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::chats::{self, Chat, ChatEvent};
use crate::actions::files;
use crate::actions::skills;
use crate::http::handlers::messages;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const MOST: i64 = 100;

/// The questions of one person that wait for their turn in a chat.
#[derive(Debug, Serialize)]
pub struct Line {
    /// The questions as they were asked, with cards in place of the files and the skill.
    pub questions: Vec<Value>,
    /// Nothing goes out until the person says so.
    pub paused: bool,
    /// Why the last attempt to send a question was refused, with its status.
    pub reason: Option<String>,
    pub status: Option<i64>,
    /// How many questions of other people wait here too.
    pub others: i64,
}

/// The parts of a new message that the line itself looks at. The rest waits untouched.
#[derive(Deserialize)]
struct Asked {
    client_id: String,
    content: String,
    files: Vec<String>,
    skill: Option<String>,
}

/// A question on its way from the line into the chat.
#[derive(Clone, Copy)]
pub struct Queued {
    pub id: i64,
    pub asked_at: i64,
}

#[derive(db::FromRow)]
struct Next {
    id: i64,
    user_id: i64,
    workspace_id: i64,
    uid: String,
    question: String,
    created_at: i64,
}

pub async fn add(user: &User, seat: &Seat, chat: &Chat, question: Value, paused: bool) -> laravel::Result<()> {
    let asked: Asked = serde_json::from_value(question.clone())?;
    let (chat_id, user_id, client_id, now) = (chat.id, user.id, &asked.client_id, now_ms());
    laravel::abort_if(asked.content.trim().is_empty() && asked.files.is_empty(), 422)?;
    for file in &asked.files {
        files::find(user, file).await?;
    }
    if let Some(skill) = &asked.skill {
        skills::find(user, seat, skill).await?;
    }
    let question = without_nul(question).to_string();
    let held = paused.then_some("");

    turn::write(async |_| {
        let known = db::query!(
            "SELECT EXISTS (SELECT 1 FROM messages WHERE chat_id = {chat_id} AND client_id = {client_id})
               OR EXISTS (SELECT 1 FROM queued_questions WHERE chat_id = {chat_id} AND client_id = {client_id})"
        )
        .scalar::<bool>()
        .await?;
        if known == Some(true) {
            return Ok(());
        }
        let waiting =
            db::query!("SELECT count(*) FROM queued_questions WHERE chat_id = {chat_id} AND user_id = {user_id}")
                .scalar::<i64>()
                .await?;
        if waiting.unwrap_or(0) >= MOST {
            laravel::abort!(409, "{}", lang::get!("Too many questions are waiting in this chat."));
        }
        db::query!(
            "INSERT INTO queued_questions (chat_id, user_id, client_id, question, held, created_at)
             VALUES ({chat_id}, {user_id}, {client_id}, {question}, {held}, {now})"
        )
        .insert()
        .await?;

        announce(chat_id).await
    })
    .await
}

/// Postgres reads no JSON with the character of code 0 in it.
fn without_nul(value: Value) -> Value {
    match value {
        Value::String(text) => Value::String(text.replace('\0', "")),
        Value::Array(values) => values.into_iter().map(without_nul).collect(),
        Value::Object(fields) => Value::Object(
            fields
                .into_iter()
                .map(|(key, value)| (key, without_nul(value)))
                .collect(),
        ),
        other => other,
    }
}

/// False when the question is not in the line any more: it has gone to the chat or was removed elsewhere.
pub async fn remove(chat_id: i64, user_id: i64, client_id: &str) -> laravel::Result<bool> {
    turn::write(async |_| {
        let removed = db::query!(
            "DELETE FROM queued_questions WHERE chat_id = {chat_id} AND user_id = {user_id} AND client_id = {client_id}"
        )
        .delete()
        .await?;
        if removed > 0 {
            announce(chat_id).await?;
        }

        Ok(removed > 0)
    })
    .await
}

/// The person has gone from the chat, and their questions go with them.
pub async fn clear(chat_id: i64, user_id: i64) -> laravel::Result<()> {
    turn::write(async |_| {
        let removed = db::query!("DELETE FROM queued_questions WHERE chat_id = {chat_id} AND user_id = {user_id}")
            .delete()
            .await?;
        if removed > 0 {
            announce(chat_id).await?;
        }

        Ok(())
    })
    .await
}

/// Lets the paused questions go, with another model or without the internet when the person chose so meanwhile.
pub async fn resume(
    chat_id: i64,
    user_id: i64,
    model_id: Option<i64>,
    web: Option<bool>,
    free: bool,
) -> laravel::Result<()> {
    turn::write(async |_| {
        db::query!(
            "UPDATE queued_questions SET held = NULL, held_status = NULL, question = (question::jsonb || jsonb_build_object(
               'free', {free}::boolean,
               'model_id', coalesce(to_jsonb({model_id}::bigint), question::jsonb -> 'model_id'),
               'web', coalesce(to_jsonb({web}::boolean), question::jsonb -> 'web')))::text
             WHERE chat_id = {chat_id} AND user_id = {user_id}"
        )
        .update()
        .await?;

        announce(chat_id).await
    })
    .await?;

    go_on(chat_id, Some(user_id)).await
}

pub async fn line(chat_id: i64, user: &User, seat: &Seat) -> laravel::Result<Line> {
    let user_id = user.id;
    let waiting: Vec<(String, Option<String>, Option<i64>, i64)> = db::query!(
        "SELECT question, held, held_status, created_at FROM queued_questions
         WHERE chat_id = {chat_id} AND user_id = {user_id} ORDER BY id"
    )
    .select_as()
    .await?;
    let others = db::query!(
        "SELECT count(*) FROM queued_questions q JOIN chat_access a ON a.chat_id = q.chat_id AND a.user_id = q.user_id
         WHERE q.chat_id = {chat_id} AND q.user_id <> {user_id}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);
    let held = waiting
        .iter()
        .find_map(|(_, held, status, _)| held.clone().map(|held| (held, *status)));
    let stuck = is_stuck(chat_id).await?;

    let mut questions = Vec::with_capacity(waiting.len());
    for (question, _, _, created_at) in waiting {
        questions.push(described(serde_json::from_str(&question)?, created_at, user, seat).await?);
    }
    let (reason, status) = held.clone().unwrap_or_default();

    Ok(Line {
        paused: !questions.is_empty() && (held.is_some() || stuck),
        questions,
        reason: Some(reason).filter(|reason| !reason.is_empty()),
        status,
        others,
    })
}

async fn described(mut question: Value, created_at: i64, user: &User, seat: &Seat) -> laravel::Result<Value> {
    let asked: Asked = serde_json::from_value(question.clone())?;
    let mut cards = Vec::with_capacity(asked.files.len());
    for uid in &asked.files {
        match files::find(user, uid).await {
            Ok(file) => cards.push(file.card()),
            Err(error) if error.status().is_client_error() => {}
            Err(error) => return Err(error),
        }
    }
    let skill = match &asked.skill {
        Some(uid) => skills::find(user, seat, uid).await.ok(),
        None => None,
    };
    question["files"] = json!(cards);
    question["skill"] = json!(skill.map(|skill| json!({ "uid": skill.uid, "title": skill.title })));
    question["created_at"] = json!(created_at);

    Ok(question)
}

/// True while more answers for this person are on their way here.
pub async fn is_busy(chat_id: i64, user_id: i64) -> laravel::Result<bool> {
    if is_stuck(chat_id).await? {
        return Ok(false);
    }
    let busy = db::query!(
        "SELECT EXISTS (SELECT 1 FROM messages WHERE chat_id = {chat_id} AND status = 'streaming' AND user_id = {user_id})
           OR (SELECT count(*) > 0 AND count(held) = 0 FROM queued_questions WHERE chat_id = {chat_id} AND user_id = {user_id})"
    )
    .scalar::<bool>()
    .await?;

    Ok(busy == Some(true))
}

/// Takes the question out of the line. False when somebody has already done it.
pub async fn take(chat_id: i64, id: i64) -> laravel::Result<bool> {
    let taken = db::query!("DELETE FROM queued_questions WHERE id = {id}")
        .delete()
        .await?;
    if taken > 0 {
        announce(chat_id).await?;
    }

    Ok(taken > 0)
}

/// The turn of the chat has come or gone, which matters only to those who wait.
pub async fn turned(chat_id: i64) -> laravel::Result<()> {
    let waiting = db::query!("SELECT EXISTS (SELECT 1 FROM queued_questions WHERE chat_id = {chat_id})")
        .scalar::<bool>()
        .await?;
    if waiting == Some(true) {
        announce(chat_id).await?;
    }

    Ok(())
}

// The journal is read by everyone in the chat, so it only says that the line changed. Each reader gets their own part.
async fn announce(chat_id: i64) -> laravel::Result<()> {
    chats::publish(chat_id, &ChatEvent::Queue).await
}

/// An answer that failed or was stopped holds the line: the next question may lean on it. So do several answers
/// among which nobody has chosen yet.
async fn last_status(chat_id: i64) -> laravel::Result<Option<String>> {
    db::query!(
        "SELECT CASE
           WHEN EXISTS (SELECT 1 FROM messages s WHERE s.chat_id = {chat_id} AND s.status = 'streaming') THEN 'streaming'
           WHEN k.id IS NULL THEN m.status
           WHEN k.decided OR EXISTS (SELECT 1 FROM messages n JOIN messages a ON a.id = n.parent_id
             WHERE a.comparison_id = k.id) THEN p.status
           ELSE 'undecided' END
         FROM messages m LEFT JOIN comparisons k ON k.id = m.comparison_id LEFT JOIN messages p ON p.id = k.picked_id
         WHERE m.chat_id = {chat_id} AND m.role = 'assistant' ORDER BY m.id DESC LIMIT 1"
    )
    .scalar::<String>()
    .await
}

async fn is_stuck(chat_id: i64) -> laravel::Result<bool> {
    Ok(!matches!(
        last_status(chat_id).await?.as_deref(),
        None | Some("done" | "streaming")
    ))
}

async fn next(chat_id: i64, insisted_by: Option<i64>) -> laravel::Result<Option<Next>> {
    let only = match last_status(chat_id).await?.as_deref() {
        None | Some("done") => None,
        Some("streaming") => return Ok(None),
        Some(_) if insisted_by.is_none() => return Ok(None),
        Some(_) => insisted_by,
    };

    db::query!(
        "SELECT q.id, q.user_id, c.workspace_id, c.uid, q.question, q.created_at
         FROM queued_questions q JOIN chats c ON c.id = q.chat_id JOIN users u ON u.id = q.user_id
         JOIN chat_access a ON a.chat_id = q.chat_id AND a.user_id = q.user_id
         WHERE q.chat_id = {chat_id} AND u.blocked_at IS NULL AND ({only}::bigint IS NULL OR q.user_id = {only})
           AND NOT EXISTS (SELECT 1 FROM queued_questions h
             WHERE h.chat_id = q.chat_id AND h.user_id = q.user_id AND h.held IS NOT NULL)
         ORDER BY q.id LIMIT 1"
    )
    .select_one_as()
    .await
}

/// Sends the next question of the chat when nothing is being answered there. A person who insists starts it
/// again after a failed answer, and one more failure stops it as before. The type is written out because a sent question ends in another call of this function.
pub fn go_on(
    chat_id: i64,
    mut insisted_by: Option<i64>,
) -> Pin<Box<dyn Future<Output = laravel::Result<()>> + Send + 'static>> {
    Box::pin(async move {
        // A server that is closing begins no new answers, and the next one finds the question in the line.
        if task::background(async { Ok(()) }).is_err() {
            return Ok(());
        }

        while let Some(next) = next(chat_id, insisted_by.take()).await? {
            let id = next.id;
            let Err(error) = send(next).await else {
                continue;
            };
            // Somebody else has asked first, so the question waits on.
            if !chats::active_answers(chat_id).await?.is_empty() {
                return Ok(());
            }
            let status = error.status();
            let reason = if status.is_client_error() {
                error.to_string()
            } else {
                tracing::error!(%error, chat_id, "a waiting question was not sent");
                lang::get!("Something went wrong on our side.").to_string()
            };
            hold(chat_id, id, &reason, i64::from(status.as_u16())).await?;
        }

        Ok(())
    })
}

async fn send(next: Next) -> laravel::Result<()> {
    let user = User::find_or_fail(next.user_id).await?;
    lang::set_locale(&user.locale);
    let seat = match Seat::in_workspace(&user, next.workspace_id).await {
        Ok(seat) => seat,
        Err(_) => Seat::of(&user).await?,
    };
    let queued = Queued {
        id: next.id,
        asked_at: next.created_at,
    };
    messages::ask(
        user,
        seat,
        next.uid,
        serde_json::from_str(&next.question)?,
        Some(queued),
    )
    .await?;

    Ok(())
}

async fn hold(chat_id: i64, id: i64, reason: &str, status: i64) -> laravel::Result<()> {
    turn::write(async |_| {
        db::query!("UPDATE queued_questions SET held = {reason}, held_status = {status} WHERE id = {id}")
            .update()
            .await?;

        announce(chat_id).await
    })
    .await
}

/// Goes on where a restart of the server cut the line.
pub async fn tick() -> laravel::Result<()> {
    let waiting = db::query!("SELECT DISTINCT chat_id FROM queued_questions WHERE held IS NULL")
        .select_as::<i64>()
        .await?;

    for chat_id in waiting {
        go_on(chat_id, None).await?;
    }

    Ok(())
}
