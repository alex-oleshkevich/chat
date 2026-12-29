use std::collections::HashMap;

use laravel::prelude::*;
use laravel::{cache, db, lang, str};
use serde::Serialize;

use crate::actions::answers;
use crate::actions::charges::Work;
use crate::actions::chats::{self, Chat, ChatEvent};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

/// Where a chat was forked from. The chat is not named when it is deleted.
#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Origin {
    pub uid: Option<String>,
    pub title: Option<String>,
    pub message_id: Option<i64>,
    /// What the model knows of the old chat instead of its messages.
    pub brief: Option<String>,
    /// The last message that was copied from the old chat.
    pub copied_until: Option<i64>,
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Fork {
    pub message_id: i64,
    pub uid: String,
    pub title: String,
}

/// Opens a new chat with a copy of everything up to this message.
pub async fn copy(user: &User, chat: &Chat, message_id: i64, client_id: &str) -> laravel::Result<String> {
    db::transaction(async |_| {
        if let Some(uid) = known(user, client_id).await? {
            return Ok(uid);
        }
        let path = path_to(chat, message_id).await?;

        let brief = brief_of(chat.id).await?;
        let (fork_id, uid) = open(user, chat, &path, client_id, brief.as_deref()).await?;
        copy_messages(user, chat, &path, fork_id).await?;

        Ok(uid)
    })
    .await
}

/// Opens a new chat that knows only a brief of what was said up to this message.
pub async fn hand_over(
    user: &User,
    seat: &Seat,
    chat: &Chat,
    message_id: i64,
    client_id: &str,
) -> laravel::Result<String> {
    // The same request comes again when the connection is lost, and a brief is paid for once.
    cache::lock(&format!("handoff:{}:{client_id}", user.id), 5.minutes())?
        .block(150.seconds())
        .get(async || {
            if let Some(uid) = known(user, client_id).await? {
                return Ok(uid);
            }
            let path = path_to(chat, message_id).await?;
            let work = Work {
                user,
                seat,
                chat_id: Some(chat.id),
                message_id: None,
                origin: "handoff",
                kind: "text",
            };
            let brief = answers::brief(&work, chat.id, message_id).await?;

            db::transaction(async |_| Ok(open(user, chat, &path, client_id, Some(&brief)).await?.1)).await
        })
        .await
}

pub async fn origin(chat: &Chat, user: &User) -> laravel::Result<Option<Origin>> {
    let (chat_id, user_id) = (chat.id, user.id);

    db::query!(
        "SELECT o.uid, o.title, CASE WHEN o.id IS NOT NULL THEN m.id END AS message_id, c.brief, c.copied_until FROM chats c
         LEFT JOIN messages m ON m.id = c.forked_from
         LEFT JOIN chats o ON o.id = m.chat_id AND EXISTS (SELECT 1 FROM chat_access a WHERE a.chat_id = o.id AND a.user_id = {user_id})
         WHERE c.id = {chat_id} AND (c.copied_until IS NOT NULL OR c.brief IS NOT NULL)"
    )
    .select_one_as()
    .await
}

/// The chats this person started from the messages of this one.
pub async fn of_chat(chat: &Chat, user: &User) -> laravel::Result<Vec<Fork>> {
    let (chat_id, user_id, workspace_id) = (chat.id, user.id, chat.workspace_id);

    db::query!(
        "SELECT c.forked_from AS message_id, c.uid, c.title FROM messages m JOIN chats c ON c.forked_from = m.id
         WHERE m.chat_id = {chat_id} AND c.user_id = {user_id} AND c.workspace_id = {workspace_id} AND c.deleted_at IS NULL
         ORDER BY c.id"
    )
    .select_as()
    .await
}

/// The chats that stand under another one in the list, with the id of that chat and how far up it is. It is the first of
/// the line in the same folder, so a fork of a fork stands beside it. A pinned chat stands alone.
pub async fn mains(user: &User, seat: &Seat) -> laravel::Result<Vec<(i64, i64, i64)>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "WITH RECURSIVE listed AS (
           SELECT id, folder_id, pinned_at, forked_from FROM chats
           WHERE user_id = {user_id} AND workspace_id = {workspace_id} AND kind = 'chat' AND NOT temporary
             AND deleted_at IS NULL AND archived_at IS NULL
         ), up(chat_id, folder_id, above, steps) AS (
           SELECT c.id, c.folder_id, m.chat_id, 1 FROM listed c JOIN messages m ON m.id = c.forked_from WHERE c.pinned_at IS NULL
           UNION ALL
           SELECT u.chat_id, u.folder_id, m.chat_id, u.steps + 1
           FROM up u JOIN chats o ON o.id = u.above JOIN messages m ON m.id = o.forked_from
         )
         SELECT u.chat_id, l.id, max(u.steps) FROM up u JOIN listed l ON l.id = u.above AND l.folder_id IS u.folder_id
         GROUP BY u.chat_id"
    )
    .select_as()
    .await
}

pub async fn brief_of(chat_id: i64) -> laravel::Result<Option<String>> {
    db::query!("SELECT brief FROM chats WHERE id = {chat_id} AND brief IS NOT NULL")
        .scalar::<String>()
        .await
}

/// A fork carries the title of the old chat until its first own question gives it the first words.
pub async fn name_by(chat_id: i64, question_id: i64, question: &str) -> laravel::Result<()> {
    if question.trim().is_empty() {
        return Ok(());
    }
    let title = chats::title_from(question);
    let named = db::query!(
        "UPDATE chats SET title = {title} WHERE id = {chat_id} AND named = 0 AND (copied_until IS NOT NULL OR brief IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = {chat_id} AND m.role = 'user' AND m.id <> {question_id}
             AND m.id > coalesce(chats.copied_until, 0))"
    )
    .update()
    .await?;
    if named == 0 {
        return Ok(());
    }

    chats::publish(chat_id, &ChatEvent::Title { title }).await
}

/// Before messages are gone for good, the oldest copy of each takes its place: the other copies and what the search by
/// meaning knows go over to it.
pub async fn pass_on(before: i64) -> laravel::Result<()> {
    let heirs: Vec<(i64, i64)> = db::query!(
        "SELECT m.copied_from, min(m.id) FROM messages o JOIN chats g ON g.id = o.chat_id AND g.deleted_at < {before}
           JOIN messages m ON m.copied_from = o.id JOIN chats c ON c.id = m.chat_id
         WHERE coalesce(c.deleted_at, {before}) >= {before} GROUP BY m.copied_from"
    )
    .select_as()
    .await?;
    let heirs = serde_json::to_string(&heirs)?;

    db::query!(
        "UPDATE messages SET copied_from = NULL, understood = (SELECT o.understood FROM messages o WHERE o.id = h.value ->> 0)
         FROM json_each({heirs}) h WHERE messages.id = h.value ->> 1"
    )
    .update()
    .await?;
    db::query!(
        "UPDATE messages SET copied_from = h.value ->> 1 FROM json_each({heirs}) h WHERE messages.copied_from = h.value ->> 0"
    )
    .update()
    .await?;
    db::query!(
        "UPDATE meanings SET message_id = h.value ->> 1 FROM json_each({heirs}) h WHERE meanings.message_id = h.value ->> 0"
    )
    .update()
    .await?;

    Ok(())
}

async fn known(user: &User, client_id: &str) -> laravel::Result<Option<String>> {
    let user_id = user.id;
    // A fork that was thrown away is not what the person asks for now.
    db::query!(
        "UPDATE chats SET client_id = client_id || ':' || id
         WHERE user_id = {user_id} AND client_id = {client_id} AND deleted_at IS NOT NULL"
    )
    .update()
    .await?;

    db::query!("SELECT uid FROM chats WHERE user_id = {user_id} AND client_id = {client_id}")
        .scalar::<String>()
        .await
}

/// The messages up to this one, the oldest first.
async fn path_to(chat: &Chat, message_id: i64) -> laravel::Result<Vec<i64>> {
    // It must leave nothing behind when it goes away.
    if chat.temporary {
        laravel::abort!(422, "{}", lang::get!("Keep this chat first."));
    }
    chats::message(chat.id, message_id).await?;
    let path: Vec<(i64, bool)> = db::query!(
        "WITH RECURSIVE path(id, depth) AS (
           VALUES ({message_id}, 0)
           UNION ALL
           SELECT m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.id WHERE m.parent_id IS NOT NULL
         )
         SELECT m.id, m.status = 'streaming' FROM path p JOIN messages m ON m.id = p.id ORDER BY p.depth DESC"
    )
    .select_as()
    .await?;
    if path.iter().any(|(_, growing)| *growing) {
        laravel::abort!(409, "{}", lang::get!("Wait for the answer or stop it."));
    }

    Ok(path.into_iter().map(|(id, _)| id).collect())
}

async fn open(
    user: &User,
    chat: &Chat,
    path: &[i64],
    client_id: &str,
    brief: Option<&str>,
) -> laravel::Result<(i64, String)> {
    let (uid, user_id, now) = (str::ulid().to_string().to_lowercase(), user.id, now_ms());
    let (old_id, forked_from) = (chat.id, path.last());
    let heard_strangers = chats::has_strange_words(old_id).await? || others_spoke(user, path).await?;

    // The brief takes a while, and the old chat may have moved or gone meanwhile.
    let id = db::query!(
        "INSERT INTO chats (uid, workspace_id, user_id, client_id, folder_id, title, model_id, web, connections, named,
           forked_from, brief, strange, heard_strangers, apart, created_at, updated_at)
         SELECT {uid}, workspace_id, {user_id}, {client_id}, folder_id, title, model_id, web, connections, 0,
           {forked_from}, {brief}, strange, {heard_strangers}, apart, {now}, {now} FROM chats WHERE id = {old_id} RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(404)?;

    Ok((id, uid))
}

/// The fork is private and has the memory of its owner, which the words of other people must not change.
async fn others_spoke(user: &User, path: &[i64]) -> laravel::Result<bool> {
    let (user_id, path) = (user.id, serde_json::to_string(path)?);

    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM json_each({path}) p JOIN messages m ON m.id = p.value
         WHERE m.role = 'user' AND m.user_id <> {user_id})"
    )
    .scalar::<bool>()
    .await?;

    Ok(found.unwrap_or(false))
}

async fn copy_messages(user: &User, chat: &Chat, path: &[i64], fork_id: i64) -> laravel::Result<()> {
    let user_id = user.id;
    let mut copies = Vec::with_capacity(path.len());
    let mut parent: Option<i64> = None;
    for old in path {
        let new = db::query!(
            "INSERT INTO messages (chat_id, user_id, parent_id, copied_from, role, content, prompt, status, error_code, model_id, model_name,
               stands_in_for, depth, form, pointed, from_skill, created_at, finished_at)
             SELECT {fork_id}, m.user_id, {parent}, coalesce(m.copied_from, m.id), m.role, m.content,
               iif(m.user_id = {user_id}, m.prompt, NULL), m.status, m.error_code, m.model_id, m.model_name, m.stands_in_for, m.depth,
               m.form, m.pointed, m.from_skill OR m.prompt IS NOT NULL OR EXISTS (SELECT 1 FROM message_skills k WHERE k.message_id = m.id),
               m.created_at, m.finished_at
             FROM messages m WHERE m.id = {old} RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        copies.push((old, new));
        parent = Some(new);
    }

    let map = serde_json::to_string(&copies)?;
    copy_belongings(user, &map).await?;
    copy_artifacts(user, chat, fork_id, &map).await?;
    db::query!("UPDATE chats SET head_id = {parent}, copied_until = {parent} WHERE id = {fork_id}")
        .update()
        .await?;

    Ok(())
}

/// `map` holds pairs of an old and a new message, in JSON.
async fn copy_belongings(user: &User, map: &str) -> laravel::Result<()> {
    let user_id = user.id;

    db::query!(
        "INSERT INTO message_fts (rowid, content)
         SELECT m.id, m.content FROM json_each({map}) c JOIN messages m ON m.id = c.value ->> 1"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO message_files (message_id, file_id)
         SELECT c.value ->> 1, f.file_id FROM json_each({map}) c JOIN message_files f ON f.message_id = c.value ->> 0"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO message_steps (message_id, call_id, seq, tool, title, status, detail)
         SELECT c.value ->> 1, s.call_id, s.seq, s.tool, s.title, s.status, s.detail
         FROM json_each({map}) c JOIN message_steps s ON s.message_id = c.value ->> 0"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at, opened_at)
         SELECT c.value ->> 1, s.number, s.url, s.title, s.text, s.read_at, s.opened_at
         FROM json_each({map}) c JOIN sources s ON s.message_id = c.value ->> 0"
    )
    .insert()
    .await?;
    // A report stays a report: it links only to its sources, and an incomplete one can be finished.
    db::query!(
        "INSERT INTO researches (answer_id, user_id, state, size, most_nano, report_nano, most_minutes, gather_model_id,
           write_model_id, plan, attempt, worked_ms, incomplete, created_at, finished_at)
         SELECT c.value ->> 1, r.user_id, r.state, r.size, r.most_nano, r.report_nano, r.most_minutes, r.gather_model_id,
           r.write_model_id, r.plan, r.attempt, r.worked_ms, r.incomplete, r.created_at, r.finished_at
         FROM json_each({map}) c JOIN researches r ON r.answer_id = c.value ->> 0 WHERE r.finished_at IS NOT NULL"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO research_findings (research_id, seq, part, title, text, created_at)
         SELECT n.id, f.seq, f.part, f.title, f.text, f.created_at
         FROM json_each({map}) c JOIN researches r ON r.answer_id = c.value ->> 0 JOIN researches n ON n.answer_id = c.value ->> 1
         JOIN research_findings f ON f.research_id = r.id"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO summaries (message_id, text, created_at)
         SELECT c.value ->> 1, s.text, s.created_at FROM json_each({map}) c JOIN summaries s ON s.message_id = c.value ->> 0"
    )
    .insert()
    .await?;
    // A skill is private to the one who called it.
    db::query!(
        "INSERT INTO message_skills (message_id, skill_id, number)
         SELECT m.id, s.skill_id, s.number FROM json_each({map}) c JOIN message_skills s ON s.message_id = c.value ->> 0
         JOIN messages m ON m.id = c.value ->> 1 WHERE m.user_id = {user_id}"
    )
    .insert()
    .await?;

    Ok(())
}

/// The fork gets its own artifacts, so work in it never changes the old chat. An artifact comes as it stood when the next
/// message was written: with the last version of these messages and what the person changed by hand after it. One that came from a
/// folder stays behind its border.
async fn copy_artifacts(user: &User, chat: &Chat, fork_id: i64, map: &str) -> laravel::Result<()> {
    let (user_id, chat_id, workspace_id, never) = (user.id, chat.id, chat.workspace_id, i64::MAX);
    let made: Vec<(i64, String, i64)> = db::query!(
        "WITH path AS (SELECT value ->> 0 AS id FROM json_each({map})),
         next AS (SELECT coalesce(min(created_at), {never}) AS at FROM messages WHERE parent_id = (SELECT max(id) FROM path)),
         used(id, number) AS (
           SELECT v.artifact_id, v.number FROM path p JOIN artifact_versions v ON v.message_id = p.id
           UNION ALL
           SELECT a.id, m.pointed ->> 'number' FROM path p JOIN messages m ON m.id = p.id
             JOIN artifacts a ON a.uid = m.pointed ->> 'artifact'
         ), base AS (SELECT id, max(number) AS number FROM used GROUP BY id)
         SELECT a.id, a.uid, coalesce(
           (SELECT min(v.number) - 1 FROM artifact_versions v, next WHERE v.artifact_id = a.id AND v.number > b.number
             AND (v.message_id IS NOT NULL OR v.created_at >= next.at)),
           (SELECT max(v.number) FROM artifact_versions v WHERE v.artifact_id = a.id))
         FROM base b JOIN artifacts a ON a.id = b.id
         WHERE a.deleted_at IS NULL AND (a.chat_id = {chat_id} OR (a.user_id = {user_id} AND a.workspace_id = {workspace_id})) ORDER BY a.id"
    )
    .select_as()
    .await?;

    let mut uids = HashMap::with_capacity(made.len());
    for (old, old_uid, last) in made {
        let uid = str::ulid().to_string().to_lowercase();
        let new = db::query!(
            "INSERT INTO artifacts (uid, workspace_id, user_id, chat_id, kind, title, apart, created_at, updated_at)
             SELECT {uid}, c.workspace_id, {user_id}, c.id, a.kind, a.title,
               a.apart OR EXISTS (SELECT 1 FROM chats o WHERE o.id = a.chat_id AND o.id <> {chat_id}
                 AND (o.apart OR (o.folder_id IS NOT NULL AND o.folder_id IS NOT c.folder_id))),
               a.created_at, a.updated_at
             FROM artifacts a JOIN chats c ON c.id = {fork_id} WHERE a.id = {old} RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        // The versions of other branches stay behind, or they would look like changes made by hand.
        db::query!(
            "INSERT INTO artifact_versions (artifact_id, number, content, note, author, message_id, created_at)
             SELECT {new}, v.number, v.content, v.note, v.author,
               (SELECT c.value ->> 1 FROM json_each({map}) c WHERE c.value ->> 0 = v.message_id), v.created_at
             FROM artifact_versions v WHERE v.artifact_id = {old} AND v.number <= {last} AND (v.message_id IS NULL
               OR v.message_id IN (SELECT c.value ->> 0 FROM json_each({map}) c)
               OR v.number IN (SELECT m.pointed ->> 'number' FROM json_each({map}) c JOIN messages m ON m.id = c.value ->> 0
                 WHERE m.pointed ->> 'artifact' = {old_uid}))"
        )
        .insert()
        .await?;
        uids.insert(old_uid, uid);
    }

    let uids = serde_json::to_string(&uids)?;
    db::query!(
        "UPDATE messages SET pointed = json_set(pointed, '$.artifact', u.value) FROM json_each({uids}) u
         WHERE chat_id = {fork_id} AND pointed ->> 'artifact' = u.key"
    )
    .update()
    .await?;

    Ok(())
}
