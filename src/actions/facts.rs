use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;

use crate::models::{Seat, User};
use crate::support::clock::now_ms;

const MOST: i64 = 200;
const MOST_CHARS: usize = 300;

/// Something the person wants every new chat to know.
#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Fact {
    pub id: i64,
    pub text: String,
    pub chat_uid: Option<String>,
    pub updated_at: i64,
}

pub async fn all(user: &User, seat: &Seat) -> laravel::Result<Vec<Fact>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT f.id, f.text, c.uid AS chat_uid, f.updated_at FROM facts f
         LEFT JOIN chats c ON c.id = f.chat_id AND c.deleted_at IS NULL
         WHERE f.user_id = {user_id} AND f.workspace_id = {workspace_id} ORDER BY f.updated_at DESC"
    )
    .select_as()
    .await
}

fn clean(text: &str) -> laravel::Result<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() || text.chars().count() > MOST_CHARS {
        laravel::abort!(422, "{}", lang::get!("Write one short sentence, up to 300 letters."));
    }

    Ok(text)
}

pub async fn add(user: &User, seat: &Seat, text: &str, chat_id: Option<i64>) -> laravel::Result<i64> {
    let (text, now) = (clean(text)?, now_ms());
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let count = db::query!("SELECT count(*) FROM facts WHERE user_id = {user_id} AND workspace_id = {workspace_id}")
        .scalar::<i64>()
        .await?;
    if count.unwrap_or(0) >= MOST {
        laravel::abort!(422, "{}", lang::get!("The memory is full. Delete something first."));
    }

    db::query!(
        "INSERT INTO facts (user_id, workspace_id, text, chat_id, created_at, updated_at)
         VALUES ({user_id}, {workspace_id}, {text}, {chat_id}, {now}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)
}

pub async fn change(user: &User, id: i64, text: &str) -> laravel::Result<()> {
    let (text, now, user_id) = (clean(text)?, now_ms(), user.id);

    let changed =
        db::query!("UPDATE facts SET text = {text}, updated_at = {now} WHERE id = {id} AND user_id = {user_id}")
            .update()
            .await?;
    laravel::abort_if(changed == 0, 404)
}

pub async fn text(user: &User, id: i64) -> laravel::Result<String> {
    let user_id = user.id;

    db::query!("SELECT text FROM facts WHERE id = {id} AND user_id = {user_id}")
        .scalar::<String>()
        .await?
        .or_abort(404)
}

pub async fn forget(user: &User, id: i64) -> laravel::Result<()> {
    let user_id = user.id;

    let gone = db::query!("DELETE FROM facts WHERE id = {id} AND user_id = {user_id}")
        .delete()
        .await?;
    laravel::abort_if(gone == 0, 404)
}

/// The part of the instructions that carries the memory. Empty when the person turned it off or shares the chat.
pub async fn for_prompt(chat_id: i64) -> laravel::Result<String> {
    let mut lines = String::new();
    for row in db::query!(
        "SELECT f.id, f.text FROM chats c JOIN users u ON u.id = c.user_id AND u.memory_on = 1
         JOIN facts f ON f.user_id = c.user_id AND f.workspace_id = c.workspace_id
         WHERE c.id = {chat_id} AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.chat_id = c.id)
         ORDER BY f.updated_at DESC LIMIT 60"
    )
    .select()
    .await?
    .iter()
    {
        let (id, text): (i64, String) = (row.try_get("id")?, row.try_get("text")?);
        lines.push_str(&format!("- #{id} {text}\n"));
    }
    if lines.is_empty() {
        return Ok(String::new());
    }

    Ok(format!(
        "\n\nWhat the person asked to remember in earlier chats. Use it when it matters and do not repeat it back:\n{lines}"
    ))
}
