use laravel::prelude::*;
use laravel::{db, lang};
use serde::{Deserialize, Serialize};

use crate::actions::artifacts::ArtifactKind;
use crate::actions::files::{self, FileCard};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;

const PAGE: usize = 40;
const MAX_PATH: i64 = 10_000;
const TITLE_CHARS: usize = 60;

#[derive(Clone, Debug, db::FromRow)]
pub struct Chat {
    pub id: i64,
    pub uid: String,
    pub title: String,
    pub folder_id: Option<i64>,
    pub model_id: Option<i64>,
    pub head_id: Option<i64>,
    pub seq: i64,
    pub web: bool,
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct ChatItem {
    pub uid: String,
    pub title: String,
    pub folder_id: Option<i64>,
    pub pinned: bool,
    pub answering: bool,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Folder {
    pub id: i64,
    pub name: String,
    pub instructions: String,
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct MessageCard {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub client_id: Option<String>,
    pub role: String,
    pub content: String,
    pub status: String,
    pub error_code: Option<String>,
    pub model_id: Option<i64>,
    pub model_name: Option<String>,
    pub created_at: i64,
    pub duration_ms: Option<i64>,
    pub provider_name: Option<String>,
    pub cost_nano: Option<i64>,
    pub estimated: bool,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    #[db(json)]
    pub versions: Vec<i64>,
    #[db(json)]
    pub files: Vec<FileCard>,
    #[db(json)]
    pub steps: Vec<Step>,
    #[db(json)]
    pub sources: Vec<SourceLink>,
    #[db(json)]
    pub artifacts: Vec<ArtifactLink>,
    #[db(json)]
    pub extras: Vec<Extra>,
    /// The name of the skill this question used.
    pub skill: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Step {
    pub call_id: String,
    pub seq: i64,
    pub tool: String,
    pub title: String,
    pub status: String,
    pub detail: Option<serde_json::Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SourceLink {
    pub number: i64,
    pub url: String,
    pub title: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ArtifactLink {
    pub uid: String,
    pub title: String,
    pub kind: ArtifactKind,
    pub number: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Extra {
    pub kind: String,
    pub model: String,
    pub cost_nano: i64,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ChatEvent {
    Message { message: Box<MessageCard> },
    Delta { id: i64, text: String },
    Thinking { id: i64 },
    Step { id: i64, step: Step },
    Head { id: i64 },
    Title { title: String },
}

#[derive(Debug, Serialize)]
pub struct Page {
    pub messages: Vec<MessageCard>,
    pub has_more: bool,
    /// The last event already included in these messages.
    pub cursor: i64,
}

#[derive(Debug, Serialize, db::FromRow)]
pub struct Hit {
    pub uid: String,
    pub title: String,
    pub message_id: Option<i64>,
    pub snippet: String,
    pub updated_at: i64,
}

pub async fn find(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Chat> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT id, uid, title, folder_id, model_id, head_id, seq, web FROM chats
         WHERE uid = {uid} AND user_id = {user_id} AND workspace_id = {workspace_id} AND deleted_at IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

pub async fn check_folder(user: &User, seat: &Seat, folder_id: i64) -> laravel::Result<()> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT id FROM folders WHERE id = {folder_id} AND user_id = {user_id} AND workspace_id = {workspace_id}"
    )
    .scalar::<i64>()
    .await?
    .or_abort(404)?;

    Ok(())
}

pub async fn folders(user: &User, seat: &Seat) -> laravel::Result<Vec<Folder>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT id, name, instructions FROM folders
         WHERE user_id = {user_id} AND workspace_id = {workspace_id} ORDER BY created_at, id"
    )
    .select_as()
    .await
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Shelf {
    Open,
    Archived,
    Trashed,
}

pub async fn list(user: &User, seat: &Seat, shelf: Shelf) -> laravel::Result<Vec<ChatItem>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let (archived, trashed) = (shelf == Shelf::Archived, shelf == Shelf::Trashed);

    db::query!(
        "SELECT c.uid, c.title, c.folder_id, c.pinned_at IS NOT NULL AS pinned, c.updated_at,
           EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND m.status = 'streaming') AS answering
         FROM chats c
         WHERE c.user_id = {user_id} AND c.workspace_id = {workspace_id} AND c.kind = 'chat' AND (c.deleted_at IS NOT NULL) = {trashed}
           AND ({trashed} OR (c.archived_at IS NOT NULL) = {archived})
         ORDER BY c.pinned_at IS NULL, c.updated_at DESC LIMIT 200"
    )
    .select_as()
    .await
}

pub async fn message(chat_id: i64, id: i64) -> laravel::Result<MessageCard> {
    db::query!("SELECT * FROM message_cards WHERE id = {id} AND chat_id = {chat_id}")
        .select_one_as()
        .await?
        .or_abort(404)
}

pub async fn path(chat_id: i64, from: i64, limit: i64) -> laravel::Result<Vec<MessageCard>> {
    db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 1 FROM messages WHERE id = {from} AND chat_id = {chat_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id WHERE p.depth < {limit}
         )
         SELECT c.* FROM path p JOIN message_cards c ON c.id = p.id ORDER BY p.depth DESC"
    )
    .select_as()
    .await
}

pub async fn page(chat: &Chat, before: Option<i64>, until: Option<i64>) -> laravel::Result<Page> {
    let chat_id = chat.id;
    let start = match before {
        Some(id) => message(chat_id, id).await?.parent_id,
        None => chat.head_id,
    };
    let Some(start) = start else {
        return Ok(Page {
            messages: Vec::new(),
            has_more: false,
            cursor: chat.seq,
        });
    };

    let messages = match until {
        Some(until) => {
            let mut all = path(chat_id, start, MAX_PATH).await?;
            let target = all.iter().position(|message| message.id == until).unwrap_or(all.len());

            all.split_off(target.saturating_sub(6).min(all.len().saturating_sub(PAGE)))
        }
        None => path(chat_id, start, PAGE as i64).await?,
    };
    let has_more = messages.first().is_some_and(|first| first.parent_id.is_some());

    Ok(Page {
        messages,
        has_more,
        cursor: chat.seq,
    })
}

/// A search can find a message in a version that is not open now.
pub async fn is_open(chat: &Chat, message_id: i64) -> laravel::Result<bool> {
    let Some(head_id) = chat.head_id else {
        return Ok(false);
    };
    let chat_id = chat.id;

    let found = db::query!(
        "WITH RECURSIVE path(id) AS (
           VALUES ({head_id})
           UNION ALL
           SELECT m.parent_id FROM path p JOIN messages m ON m.id = p.id AND m.chat_id = {chat_id}
           WHERE m.parent_id IS NOT NULL
         )
         SELECT count(*) FROM path WHERE id = {message_id}"
    )
    .scalar::<i64>()
    .await?;

    Ok(found.unwrap_or(0) > 0)
}

pub async fn publish(chat_id: i64, event: &ChatEvent) -> laravel::Result<()> {
    let (payload, now) = (serde_json::to_string(event)?, now_ms());

    let seq = db::query!("UPDATE chats SET seq = seq + 1 WHERE id = {chat_id} RETURNING seq")
        .update_returning_as::<i64>()
        .await?;

    db::query!(
        "INSERT INTO chat_events (chat_id, seq, payload, created_at) VALUES ({chat_id}, {seq}, {payload}, {now})"
    )
    .insert()
    .await?;

    db::after_commit(async move || {
        laravel::resolve::<Live>().await?.wake(chat_id);

        Ok(())
    })
    .await
}

pub async fn publish_message(chat_id: i64, id: i64) -> laravel::Result<()> {
    let message = Box::new(message(chat_id, id).await?);

    publish(chat_id, &ChatEvent::Message { message }).await
}

pub async fn ask(chat_id: i64, parent: Option<i64>, client_id: &str, content: &str) -> laravel::Result<i64> {
    let now = now_ms();

    let id = db::query!(
        "INSERT INTO messages (chat_id, parent_id, client_id, role, content, status, created_at)
         VALUES ({chat_id}, {parent}, {client_id}, 'user', {content}, 'done', {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    db::query!("INSERT INTO message_fts(rowid, content) VALUES ({id}, {content})")
        .insert()
        .await?;

    Ok(id)
}

/// The files a person put into their question.
pub async fn attach(user: &User, chat_id: i64, message_id: i64, uids: &[String]) -> laravel::Result<()> {
    for uid in uids {
        let file = files::find(user, uid).await?;
        let file_id = file.id;
        files::attach(message_id, file_id).await?;
        db::query!("UPDATE files SET chat_id = {chat_id} WHERE id = {file_id} AND chat_id IS NULL")
            .update()
            .await?;
    }

    Ok(())
}

pub async fn ensure_idle(chat_id: i64) -> laravel::Result<()> {
    if active_answer(chat_id).await?.is_some() {
        laravel::abort!(409, "{}", lang::get!("Wait for the answer or stop it."));
    }

    Ok(())
}

pub async fn active_answer(chat_id: i64) -> laravel::Result<Option<i64>> {
    db::query!("SELECT id FROM messages WHERE chat_id = {chat_id} AND status = 'streaming'")
        .scalar::<i64>()
        .await
}

pub async fn open_version(chat_id: i64, message_id: i64) -> laravel::Result<()> {
    db::transaction(async |_| {
        ensure_idle(chat_id).await?;
        message(chat_id, message_id).await?;

        let tip = db::query!(
            "WITH RECURSIVE down(id, depth) AS (
               VALUES ({message_id}, 0)
               UNION ALL
               SELECT (SELECT max(m.id) FROM messages m WHERE m.chat_id = {chat_id} AND m.parent_id = d.id), d.depth + 1
               FROM down d WHERE d.id IS NOT NULL
             )
             SELECT id FROM down WHERE id IS NOT NULL ORDER BY depth DESC LIMIT 1"
        )
        .scalar::<i64>()
        .await?
        .or_abort(404)?;

        db::query!("UPDATE chats SET head_id = {tip} WHERE id = {chat_id}")
            .update()
            .await?;

        publish(chat_id, &ChatEvent::Head { id: tip }).await
    })
    .await
}

pub async fn search(user: &User, seat: &Seat, text: &str) -> laravel::Result<Vec<Hit>> {
    let Some(words) = match_query(text) else {
        return Ok(Vec::new());
    };
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    let mut hits: Vec<Hit> = db::query!(
        "SELECT c.uid, c.title, NULL AS message_id, highlight(title_fts, 0, char(2), char(3)) AS snippet, c.updated_at
         FROM title_fts JOIN chats c ON c.id = title_fts.rowid
         WHERE title_fts MATCH {words} AND c.user_id = {user_id} AND c.workspace_id = {workspace_id} AND c.deleted_at IS NULL
           AND c.kind = 'chat'
         ORDER BY c.updated_at DESC LIMIT 8"
    )
    .select_as()
    .await?;

    hits.extend(
        db::query!(
            "SELECT c.uid, c.title, m.id AS message_id, snippet(message_fts, 0, char(2), char(3), '…', 14) AS snippet,
               m.created_at AS updated_at
             FROM message_fts JOIN messages m ON m.id = message_fts.rowid JOIN chats c ON c.id = m.chat_id
             WHERE message_fts MATCH {words} AND c.user_id = {user_id} AND c.workspace_id = {workspace_id}
               AND c.deleted_at IS NULL AND c.kind = 'chat'
             ORDER BY rank LIMIT 24"
        )
        .select_as::<Hit>()
        .await?,
    );

    Ok(hits)
}

fn match_query(raw: &str) -> Option<String> {
    let words: Vec<String> = raw
        .split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .take(8)
        .map(|word| format!("\"{word}\"*"))
        .collect();

    (!words.is_empty()).then(|| words.join(" "))
}

pub fn title_from(content: &str) -> String {
    let line = content
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    let words = line
        .trim_start_matches(['#', '*', '>', '-', '`', ' '])
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    if words.is_empty() {
        return lang::get!("New chat").to_string();
    }
    if words.chars().count() <= TITLE_CHARS {
        return words;
    }

    let cut: String = words.chars().take(TITLE_CHARS).collect();
    let whole = cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head);

    format!("{}…", whole.trim_end_matches([',', '.', ':', ';', ' ']))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_are_cut_on_a_word() {
        assert_eq!(title_from("## Привет, мир\nвторая строка"), "Привет, мир");
        assert_eq!(
            title_from("Посмотри условия весенней ярмарки и наши остатки, что берём и что нужно успеть сделать?"),
            "Посмотри условия весенней ярмарки и наши остатки, что берём…"
        );
    }

    #[test]
    fn search_text_cannot_inject_match_syntax() {
        assert_eq!(
            match_query("глаз\" OR (x) NEAR*").unwrap(),
            "\"глаз\"* \"OR\"* \"x\"* \"NEAR\"*"
        );
        assert!(match_query("\"*()").is_none());
    }
}
