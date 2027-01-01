use laravel::prelude::*;
use laravel::{db, lang};
use serde::{Deserialize, Serialize};

use crate::actions::artifacts::ArtifactKind;
use crate::actions::files::{self, FileCard};
use crate::actions::forks;
use crate::actions::researches::Size;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::turn;

const PAGE: usize = 40;
const MAX_PATH: i64 = 10_000;
const TITLE_CHARS: usize = 60;
/// How many chats a search shows.
const MOST_CHATS: usize = 24;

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
    pub connections: Option<String>,
    /// The models that answer together here, as a JSON list.
    pub compare: Option<String>,
    pub workspace_id: i64,
    /// What the person may do here: owner, writer or reader.
    pub role: String,
    /// Leaves no trace: it is in no list and goes away by itself.
    pub temporary: bool,
}

/// How much work the person wants from an answer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Depth {
    #[default]
    Usual,
    Think,
    Research,
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct ChatItem {
    pub uid: String,
    pub title: String,
    pub folder_id: Option<i64>,
    pub pinned: bool,
    pub answering: bool,
    pub updated_at: i64,
    pub mine: bool,
    /// How many people are here besides the owner.
    pub guests: i64,
    pub forked: bool,
    /// A task by schedule made it.
    pub by_task: bool,
    /// The chat it stands under in the list.
    pub under: Option<String>,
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
    /// A task by schedule asked this, and the content is only its title.
    pub by_task: bool,
    pub status: String,
    pub error_code: Option<String>,
    pub model_id: Option<i64>,
    pub model_name: Option<String>,
    /// The model that was asked first and did not answer.
    pub stands_in_for: Option<String>,
    pub depth: Depth,
    pub created_at: i64,
    pub duration_ms: Option<i64>,
    #[db(json)]
    pub versions: Vec<i64>,
    /// Set when other models answered the same question together with this one.
    #[db(json)]
    pub comparison: Option<ComparisonLink>,
    #[db(json)]
    pub files: Vec<FileCard>,
    #[db(json)]
    pub steps: Vec<Step>,
    #[db(json)]
    pub sources: Vec<SourceLink>,
    #[db(json)]
    pub artifacts: Vec<ArtifactLink>,
    /// The name of the skill this question used.
    pub skill: Option<String>,
    pub user_id: Option<i64>,
    pub author: Option<String>,
    /// The answers a person gave in a form of the previous message.
    #[db(json)]
    pub form: Option<serde_json::Value>,
    /// The artifact, its title and the name of the part this question is about.
    #[db(json)]
    pub pointed: Option<serde_json::Value>,
    #[db(json)]
    pub screens: Vec<ScreenLink>,
    /// Ordered videos that are not here yet.
    #[db(json)]
    pub videos: Vec<VideoLink>,
    /// What the model knows of the chat up to this message, when it no longer reads it whole.
    pub summary: Option<String>,
    /// What the person who looks thinks of this answer.
    pub rating: Option<bool>,
    /// How the research for this answer goes.
    #[db(json)]
    pub research: Option<ResearchCard>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ResearchCard {
    /// searching, writing, done, stopped or failed.
    pub state: String,
    pub size: Size,
    /// Money, time or a stop ended the search early, so it can go on.
    pub incomplete: bool,
    /// The last part with a note, and how many parts the plan has.
    pub part: Option<i64>,
    pub parts: Option<i64>,
}

impl MessageCard {
    /// Finds in the owner's other chats and files are nobody else's business.
    pub fn without_finds(mut self) -> Self {
        self.sources.retain(|source| !is_find(&source.url));

        self
    }
}

/// The same for an event of the journal, which was written for the owner.
pub fn event_without_finds(payload: String) -> String {
    let Ok(mut event) = serde_json::from_str::<serde_json::Value>(&payload) else {
        return payload;
    };
    match event["message"]["sources"].as_array_mut() {
        Some(sources) => sources.retain(|source| !source["url"].as_str().is_some_and(is_find)),
        None => return payload,
    }

    event.to_string()
}

/// True for a source from the person's own chats and files, not from the internet.
pub fn is_find(url: &str) -> bool {
    url.starts_with(laravel::config().app.url.trim_end_matches('/'))
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ComparisonLink {
    pub id: i64,
    pub place: i64,
    /// The answer the chat goes on with.
    pub picked_id: Option<i64>,
    /// The person chose it. Until then it is the first one.
    pub decided: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct VideoLink {
    pub id: i64,
    pub title: String,
    pub failed: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScreenLink {
    pub call_id: String,
    pub connection: String,
    pub host: String,
    pub height: Option<i64>,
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

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ChatEvent {
    Message {
        message: Box<MessageCard>,
    },
    Delta {
        id: i64,
        text: String,
    },
    Thinking {
        id: i64,
    },
    /// A piece of the arguments, in JSON, of a call that makes an artifact.
    Draft {
        id: i64,
        call_id: String,
        text: String,
    },
    Step {
        id: i64,
        step: Step,
    },
    Head {
        id: i64,
    },
    Title {
        title: String,
    },
    /// The questions in line have changed. Each reader gets their own ones in an event `queue` instead of this.
    Queue,
}

#[derive(Debug, Serialize)]
pub struct Page {
    pub messages: Vec<MessageCard>,
    /// The other answers of the comparisons among these messages.
    pub beside: Vec<MessageCard>,
    pub has_more: bool,
    /// The last event already included in these messages.
    pub cursor: i64,
}

/// A chat where the words were found.
#[derive(Debug, Serialize, db::FromRow)]
pub struct Hit {
    pub uid: String,
    /// The found words stand between the characters 2 and 3, here and in the snippet.
    pub title: String,
    /// The message that fits best. None when only the title has the words.
    pub message_id: Option<i64>,
    pub snippet: String,
    pub updated_at: i64,
    /// In how many more messages of the chat the words are.
    pub more: i64,
}

pub async fn find(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Chat> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT c.id, c.uid, c.title, c.folder_id, c.model_id, c.head_id, c.seq, c.web, c.connections, c.compare, c.workspace_id, a.role, c.temporary
         FROM chats c JOIN chat_access a ON a.chat_id = c.id AND a.user_id = {user_id}
         WHERE c.uid = {uid} AND (a.role <> 'owner' OR c.workspace_id = {workspace_id})"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

pub async fn to_write(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Chat> {
    let chat = find(user, seat, uid).await?;
    if chat.role == "reader" {
        laravel::abort!(403, "{}", lang::get!("You can only read this chat."));
    }

    Ok(chat)
}

pub async fn own(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Chat> {
    let chat = find(user, seat, uid).await?;
    laravel::abort_unless(chat.role == "owner", 403)?;

    Ok(chat)
}

/// Whoever asks pays: from the workspace of the chat when they work there, otherwise from their own.
pub async fn payer(user: &User, chat: &Chat) -> laravel::Result<Seat> {
    match Seat::in_workspace(user, chat.workspace_id).await {
        Ok(seat) => Ok(seat),
        Err(_) => Seat::of(user).await,
    }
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

/// Moves a chat with everything that was said in it and the forks under it. The memory of the folder stays in the folder.
pub async fn move_to(user: &User, seat: &Seat, chat: &Chat, folder_id: Option<i64>) -> laravel::Result<()> {
    if chat.folder_id == folder_id {
        return Ok(());
    }
    let mut group = vec![chat.id];
    for (fork_id, main_id, _) in forks::mains(user, seat).await? {
        if main_id == chat.id {
            group.push(fork_id);
        }
    }
    for id in group {
        // The answer being written knows the memory of the old folder and could carry it to the new place.
        ensure_idle(id).await?;
        db::query!("UPDATE chats SET folder_id = {folder_id}, apart = false WHERE id = {id}")
            .update()
            .await?;
    }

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

/// How many chats of one list come at once. The sidebar has the same number.
const PORTION: i64 = 100;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Shelf {
    Open,
    Archived,
    Trashed,
}

/// The newest chats of every folder and of the list without a folder. A chat comes with its forks, however old it is.
pub async fn list(user: &User, seat: &Seat, shelf: Shelf) -> laravel::Result<Vec<ChatItem>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let (archived, trashed) = (shelf == Shelf::Archived, shelf == Shelf::Trashed);
    let mains = match shelf {
        Shelf::Open => forks::mains(user, seat).await?,
        Shelf::Archived | Shelf::Trashed => Vec::new(),
    };
    let mains = serde_json::to_string(&mains)?;

    // The last one is never such an old chat, because the next portion begins after it.
    db::query!(
        "WITH mains AS MATERIALIZED (SELECT (value ->> 0)::bigint AS chat_id, (value ->> 1)::bigint AS main_id
             FROM json_array_elements({mains}::json)),
           shown AS (
             SELECT c.id, c.uid, c.title, c.folder_id, c.pinned_at IS NOT NULL AS pinned, c.updated_at,
               EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND m.status = 'streaming') AS answering,
               c.user_id = {user_id} AS mine, (SELECT count(*) FROM chat_members g WHERE g.chat_id = c.id) AS guests,
               c.forked_from IS NOT NULL AS forked,
                EXISTS (SELECT 1 FROM loop_runs r WHERE r.chat_id = c.id) AS by_task, u.main_id,
               row_number() OVER (PARTITION BY c.folder_id ORDER BY c.pinned_at IS NULL, c.updated_at DESC) AS place
             FROM chats c LEFT JOIN mains u ON u.chat_id = c.id
             WHERE c.kind = 'chat' AND NOT c.temporary AND (c.deleted_at IS NOT NULL) = {trashed} AND ({trashed} OR (c.archived_at IS NOT NULL) = {archived})
               AND c.id IN (SELECT id FROM chats WHERE user_id = {user_id} AND workspace_id = {workspace_id}
                 UNION SELECT chat_id FROM chat_members WHERE user_id = {user_id} AND NOT {trashed}))
         SELECT uid, title, folder_id, pinned, updated_at, answering, mine, guests, forked, by_task,
           (SELECT o.uid FROM chats o WHERE o.id = main_id) AS under
         FROM shown
         WHERE place <= {PORTION} OR id IN (SELECT main_id FROM shown WHERE place <= {PORTION})
         ORDER BY pinned DESC, max(updated_at) OVER (PARTITION BY coalesce(main_id, id)) DESC, main_id IS NOT NULL, updated_at DESC"
    )
    .select_as()
    .await
}

pub async fn older(user: &User, seat: &Seat, folder_id: Option<i64>, before: i64) -> laravel::Result<Vec<ChatItem>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let mains = serde_json::to_string(&forks::mains(user, seat).await?)?;

    db::query!(
        "WITH mains AS MATERIALIZED (SELECT (value ->> 0)::bigint AS chat_id, (value ->> 1)::bigint AS main_id
           FROM json_array_elements({mains}::json))
         SELECT c.uid, c.title, c.folder_id, false AS pinned, c.updated_at, false AS answering, true AS mine,
           (SELECT count(*) FROM chat_members g WHERE g.chat_id = c.id) AS guests, c.forked_from IS NOT NULL AS forked,
            EXISTS (SELECT 1 FROM loop_runs r WHERE r.chat_id = c.id) AS by_task,
           (SELECT o.uid FROM mains u JOIN chats o ON o.id = u.main_id WHERE u.chat_id = c.id) AS under
         FROM chats c
         WHERE c.kind = 'chat' AND NOT c.temporary AND c.deleted_at IS NULL AND c.archived_at IS NULL AND c.pinned_at IS NULL
           AND c.user_id = {user_id} AND c.workspace_id = {workspace_id} AND c.folder_id IS NOT DISTINCT FROM {folder_id} AND c.updated_at < {before}
         ORDER BY c.updated_at DESC LIMIT {PORTION}"
    )
    .select_as()
    .await
}

pub async fn message(chat_id: i64, id: i64) -> laravel::Result<MessageCard> {
    db::query!(
        "SELECT c.*, (SELECT text FROM summaries WHERE message_id = c.id) AS summary, NULL::boolean AS rating FROM message_cards c
         WHERE c.id = {id} AND c.chat_id = {chat_id}"
    )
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
         SELECT c.*, s.text AS summary, NULL::boolean AS rating FROM path p JOIN message_cards c ON c.id = p.id LEFT JOIN summaries s ON s.message_id = c.id
         ORDER BY p.depth DESC"
    )
    .select_as()
    .await
}

pub async fn page(user: &User, chat: &Chat, before: Option<i64>, until: Option<i64>) -> laravel::Result<Page> {
    let chat_id = chat.id;
    // Text written between these reads would come twice, so the row of the chat is held while they go on.
    let (head_id, seq) = db::query!("SELECT head_id, seq FROM chats WHERE id = {chat_id} FOR SHARE")
        .select_one_as::<(Option<i64>, i64)>()
        .await?
        .or_abort(404)?;
    let start = match before {
        Some(id) => message(chat_id, id).await?.parent_id,
        None => head_id,
    };
    let Some(start) = start else {
        return Ok(Page {
            messages: Vec::new(),
            beside: Vec::new(),
            has_more: false,
            cursor: seq,
        });
    };

    let mut messages = match until {
        Some(until) => {
            let mut all = path(chat_id, start, MAX_PATH).await?;
            let target = all.iter().position(|message| message.id == until).unwrap_or(all.len());

            all.split_off(target.saturating_sub(6).min(all.len().saturating_sub(PAGE)))
        }
        None => path(chat_id, start, PAGE as i64).await?,
    };
    let has_more = messages.first().is_some_and(|first| first.parent_id.is_some());
    rate(user, &mut messages).await?;
    let beside = beside(&messages).await?;
    let shown = |messages: Vec<MessageCard>| match chat.role == "owner" {
        true => messages,
        false => messages.into_iter().map(MessageCard::without_finds).collect(),
    };

    Ok(Page {
        beside: shown(beside),
        messages: shown(messages),
        has_more,
        cursor: seq,
    })
}

async fn rate(user: &User, messages: &mut [MessageCard]) -> laravel::Result<()> {
    let ids: Vec<i64> = messages.iter().map(|message| message.id).collect();
    let (user_id, ids) = (user.id, serde_json::to_string(&ids)?);
    let ratings: Vec<(i64, bool)> = db::query!(
        "SELECT message_id, good FROM ratings WHERE user_id = {user_id} AND message_id IN (SELECT value::bigint FROM json_array_elements_text({ids}::json))"
    )
    .select_as()
    .await?;
    for (id, good) in ratings {
        if let Some(message) = messages.iter_mut().find(|message| message.id == id) {
            message.rating = Some(good);
        }
    }

    Ok(())
}

async fn beside(messages: &[MessageCard]) -> laravel::Result<Vec<MessageCard>> {
    let comparisons: Vec<i64> = messages
        .iter()
        .filter_map(|message| Some(message.comparison.as_ref()?.id))
        .collect();
    if comparisons.is_empty() {
        return Ok(Vec::new());
    }
    let shown: Vec<i64> = messages.iter().map(|message| message.id).collect();
    let (comparisons, shown) = (serde_json::to_string(&comparisons)?, serde_json::to_string(&shown)?);

    // An answer asked for again stands in the place of the old one.
    db::query!(
        "SELECT c.*, NULL AS summary, NULL::boolean AS rating FROM message_cards c
         WHERE c.id IN (SELECT max(id) FROM messages
             WHERE comparison_id IN (SELECT value::bigint FROM json_array_elements_text({comparisons}::json))
             GROUP BY comparison_id, place)
           AND c.id NOT IN (SELECT value::bigint FROM json_array_elements_text({shown}::json)) ORDER BY c.id"
    )
    .select_as()
    .await
}

/// A place in the open branch of a chat.
#[derive(Debug, Serialize, db::FromRow)]
pub struct Mark {
    pub id: i64,
    pub text: String,
    pub created_at: i64,
}

/// Every question of the open branch, the ones not yet loaded by the page included.
pub async fn questions(chat: &Chat) -> laravel::Result<Vec<Mark>> {
    let (chat_id, head_id) = (chat.id, chat.head_id);

    db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 1 FROM messages WHERE id = {head_id} AND chat_id = {chat_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id WHERE p.depth < {MAX_PATH}
         )
         SELECT m.id, m.created_at, coalesce(nullif(substr(trim(m.content), 1, 200), ''),
             (SELECT f.name FROM message_files mf JOIN files f ON f.id = mf.file_id WHERE mf.message_id = m.id LIMIT 1), '') AS text
         FROM path p JOIN messages m ON m.id = p.id WHERE m.role = 'user' ORDER BY p.depth DESC"
    )
    .select_as()
    .await
}

const MOST_MARKS: i64 = 100;

/// Where these words are in the open branch, in the order of the chat.
pub async fn find_in(chat: &Chat, text: &str) -> laravel::Result<Vec<Mark>> {
    let Some(words) = match_query(text) else {
        return Ok(Vec::new());
    };
    let (chat_id, head_id) = (chat.id, chat.head_id);

    db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 1 FROM messages WHERE id = {head_id} AND chat_id = {chat_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id WHERE p.depth < {MAX_PATH}
         )
         SELECT m.id,
           concat(CASE WHEN strpos(m.content, cut.plain) > 1 THEN '…' END, marked.text,
             CASE WHEN right(rtrim(m.content, E' .!?\\n'), length(cut.plain)) <> rtrim(cut.plain, E' .!?\\n') THEN '…' END) AS text,
           m.created_at
         FROM path p JOIN message_search s ON s.message_id = p.id JOIN messages m ON m.id = p.id
           CROSS JOIN LATERAL (SELECT ts_headline('words', m.content, to_tsquery('words', {words}),
             'StartSel=' || chr(2) || ', StopSel=' || chr(3) || ', MaxWords=14, MinWords=7') AS text) AS marked
           CROSS JOIN LATERAL (SELECT translate(marked.text, chr(2) || chr(3), '') AS plain) AS cut
         WHERE s.tsv @@ to_tsquery('words', {words})
         ORDER BY p.depth DESC LIMIT {MOST_MARKS}"
    )
    .select_as()
    .await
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

    // One statement, or a reader could meet a number whose event is not there yet.
    db::query!(
        "WITH bumped AS (UPDATE chats SET seq = seq + 1 WHERE id = {chat_id} RETURNING id, seq)
         INSERT INTO chat_events (chat_id, seq, payload, created_at) SELECT id, seq, {payload}, {now} FROM bumped"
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

pub async fn ask(
    user_id: i64,
    chat_id: i64,
    parent: Option<i64>,
    client_id: &str,
    content: &str,
) -> laravel::Result<i64> {
    let (now, content) = (now_ms(), content.replace('\0', ""));

    let id = db::query!(
        "INSERT INTO messages (chat_id, user_id, parent_id, client_id, role, content, status, created_at)
         VALUES ({chat_id}, {user_id}, {parent}, {client_id}, 'user', {content}, 'done', {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    index(id).await?;

    Ok(id)
}

/// Makes the words of a message findable. Postgres refuses more than about a megabyte of them, so only the beginning of
/// a huge text is searched. An address is one word to it, and `translate` makes its parts words of their own.
pub async fn index(message_id: i64) -> laravel::Result<()> {
    db::query!(
        "INSERT INTO message_search (message_id, tsv)
         SELECT id, to_tsvector('words', translate(left(content, 200000), '@./-_', '     '))
         FROM messages WHERE id = {message_id}
         ON CONFLICT (message_id) DO UPDATE SET tsv = excluded.tsv"
    )
    .insert()
    .await?;

    Ok(())
}

/// Shows a message that nobody but people will answer.
pub async fn set_head(chat_id: i64, message_id: i64) -> laravel::Result<()> {
    let now = now_ms();
    db::query!("UPDATE chats SET head_id = {message_id}, updated_at = {now} WHERE id = {chat_id}")
        .update()
        .await?;
    publish_message(chat_id, message_id).await?;

    publish(chat_id, &ChatEvent::Head { id: message_id }).await
}

/// Notes that the person asked for more than a usual answer.
pub async fn deepen(message_id: i64, depth: Depth) -> laravel::Result<()> {
    if depth != Depth::Usual {
        db::query!("UPDATE messages SET depth = {depth} WHERE id = {message_id}")
            .update()
            .await?;
    }

    Ok(())
}

/// The files a person put into their question.
pub async fn attach(user: &User, chat_id: i64, message_id: i64, uids: &[String]) -> laravel::Result<()> {
    for uid in uids {
        let file = files::find(user, uid).await?;
        let file_id = file.id;
        files::attach(message_id, file_id).await?;
        // A temporary chat takes its files with it, so it must not own one that is kept somewhere else.
        db::query!(
            "UPDATE files SET chat_id = {chat_id} WHERE id = {file_id} AND chat_id IS NULL
               AND (NOT (SELECT temporary FROM chats WHERE id = {chat_id}) OR (with_question AND NOT starred
                 AND NOT EXISTS (SELECT 1 FROM folder_files k WHERE k.file_id = files.id)
                 AND NOT EXISTS (SELECT 1 FROM message_files o JOIN messages m ON m.id = o.message_id
                   WHERE o.file_id = files.id AND m.chat_id <> {chat_id})))"
        )
        .update()
        .await?;
    }

    Ok(())
}

/// More than one person is in the chat.
pub async fn is_room(chat_id: i64) -> laravel::Result<bool> {
    let found = db::query!("SELECT EXISTS (SELECT 1 FROM chat_members WHERE chat_id = {chat_id})")
        .scalar::<bool>()
        .await?;

    Ok(found.unwrap_or(false))
}

/// Several people wrote here, even if one of them is alone now: the others left, or it is a fork of a shared chat.
pub async fn has_several_authors(chat_id: i64) -> laravel::Result<bool> {
    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM chat_members WHERE chat_id = {chat_id})
           OR (SELECT count(DISTINCT user_id) FROM messages WHERE chat_id = {chat_id} AND role = 'user') > 1"
    )
    .scalar::<bool>()
    .await?;

    Ok(found.unwrap_or(false))
}

/// It begins with messages from a shared link of another person.
pub async fn was_taken(chat_id: i64) -> laravel::Result<bool> {
    let found = db::query!("SELECT EXISTS (SELECT 1 FROM messages WHERE chat_id = {chat_id} AND taken)")
        .scalar::<bool>()
        .await?;

    Ok(found.unwrap_or(false))
}

pub async fn ensure_idle(chat_id: i64) -> laravel::Result<()> {
    if !active_answers(chat_id).await?.is_empty() {
        laravel::abort!(409, "{}", lang::get!("Wait for the answer or stop it."));
    }

    Ok(())
}

/// The answers being written now. Several models can answer one question together.
pub async fn active_answers(chat_id: i64) -> laravel::Result<Vec<i64>> {
    db::query!("SELECT id FROM messages WHERE chat_id = {chat_id} AND status = 'streaming' ORDER BY place")
        .select_as::<i64>()
        .await
}

/// True once the chat holds words written by strangers: skills, pages, files or answers of connected services. They must
/// not be able to change the memory or spend much, so then the person is asked first. A fork inherits this.
pub async fn has_strange_words(chat_id: i64) -> laravel::Result<bool> {
    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM chats WHERE id = {chat_id} AND (strange OR heard_strangers))
           OR EXISTS (SELECT 1 FROM sources s JOIN messages m ON m.id = s.message_id WHERE m.chat_id = {chat_id})
           OR EXISTS (SELECT 1 FROM files WHERE chat_id = {chat_id} AND origin = 'upload')
           OR EXISTS (SELECT 1 FROM connection_calls WHERE chat_id = {chat_id})"
    )
    .scalar::<bool>()
    .await?;

    Ok(found.unwrap_or(false))
}

/// How many letters of this chat go to a model with the next question.
pub async fn letters(chat: &Chat) -> laravel::Result<usize> {
    let (tip, chat_id, shown) = (chat.head_id, chat.id, files::SHOWN_CHARS as i64);
    let letters = db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM messages WHERE id = {tip} AND chat_id = {chat_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id
         ), known(depth) AS (SELECT min(p.depth) FROM path p JOIN summaries s ON s.message_id = p.id)
         SELECT coalesce(sum(length(coalesce(m.prompt, m.content)) + (SELECT coalesce(sum(least(length(coalesce(f.text, '')), {shown})), 0)
           FROM message_files mf JOIN files f ON f.id = mf.file_id WHERE mf.message_id = m.id AND m.role = 'user')), 0)
         FROM path p JOIN messages m ON m.id = p.id WHERE p.depth < coalesce((SELECT depth FROM known), {MAX_PATH})"
    )
    .scalar::<i64>()
    .await?;

    Ok(usize::try_from(letters.unwrap_or(0))?)
}

/// What was said last in the open branch.
pub async fn last_words(chat: &Chat, most: usize) -> laravel::Result<String> {
    let (tip, chat_id) = (chat.head_id, chat.id);
    let said: Vec<(String, String)> = db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM messages WHERE id = {tip} AND chat_id = {chat_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id WHERE p.depth < 5
         )
         SELECT m.role, substr(CASE WHEN m.prompt IS NULL OR EXISTS (SELECT 1 FROM chat_members g WHERE g.chat_id = m.chat_id) THEN m.content ELSE m.prompt END, 1, 2000) FROM path p JOIN messages m ON m.id = p.id ORDER BY p.depth DESC"
    )
    .select_as()
    .await?;
    let said: Vec<String> = said.iter().map(|(role, words)| format!("{role}: {words}")).collect();
    let said = said.join("\n\n");
    let skipped = said.chars().count().saturating_sub(most);

    Ok(said.chars().skip(skipped).collect())
}

pub async fn open_version(chat_id: i64, message_id: i64) -> laravel::Result<()> {
    turn::write(async |_| {
        ensure_idle(chat_id).await?;
        message(chat_id, message_id).await?;

        go_to(chat_id, message_id).await
    })
    .await
}

/// Opens the newest branch that goes through this message.
pub async fn go_to(chat_id: i64, message_id: i64) -> laravel::Result<()> {
    let tip = db::query!(
        "WITH RECURSIVE down(id, depth) AS (
           VALUES ({message_id}, 0)
           UNION ALL
           SELECT (SELECT max(m.id) FROM messages m LEFT JOIN comparisons k ON k.id = m.comparison_id
             WHERE m.chat_id = {chat_id} AND m.parent_id = d.id AND (k.id IS NULL OR k.picked_id = m.id)), d.depth + 1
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
}

pub async fn search(user: &User, seat: &Seat, text: &str) -> laravel::Result<Vec<Hit>> {
    let Some(words) = match_query(text) else {
        return Ok(Vec::new());
    };
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    let mut hits: Vec<Hit> = db::query!(
        "SELECT c.uid, ts_headline('words', c.title, to_tsquery('words', {words}),
             'HighlightAll=true, StartSel=' || chr(2) || ', StopSel=' || chr(3)) AS title,
           NULL::bigint AS message_id, '' AS snippet, c.updated_at, 0 AS more
         FROM chats c
         WHERE to_tsvector('words', translate(c.title, '@./-_', '     ')) @@ to_tsquery('words', {words}) AND c.deleted_at IS NULL
           AND c.id IN (SELECT id FROM chats WHERE user_id = {user_id} AND workspace_id = {workspace_id}
               UNION SELECT chat_id FROM chat_members WHERE user_id = {user_id})
           AND c.kind = 'chat' AND NOT c.temporary
         ORDER BY c.updated_at DESC LIMIT 8"
    )
    .select_as()
    .await?;

    // `OFFSET 0` keeps the match behind the person's own chats: a common word stands in the messages of everybody.
    let messages: Vec<Hit> = db::query!(
        "WITH mine AS MATERIALIZED (
           SELECT id FROM chats WHERE user_id = {user_id} AND workspace_id = {workspace_id}
           UNION SELECT chat_id FROM chat_members WHERE user_id = {user_id}
         ), found AS MATERIALIZED (
           SELECT m.id, m.chat_id, coalesce(m.copied_from, m.id) AS original,
             -ts_rank(s.tsv, to_tsquery('words', {words}), 1) AS place
           FROM mine JOIN chats c ON c.id = mine.id JOIN messages m ON m.chat_id = c.id
             CROSS JOIN LATERAL (SELECT tsv FROM message_search WHERE message_id = m.id OFFSET 0) AS s
           WHERE s.tsv @@ to_tsquery('words', {words}) AND c.deleted_at IS NULL AND c.kind = 'chat' AND NOT c.temporary
         ), once AS (
           SELECT *, row_number() OVER (PARTITION BY original ORDER BY id) AS twin FROM found
         ), best AS (
           SELECT id, chat_id, place, row_number() OVER (PARTITION BY chat_id ORDER BY place, id) AS turn,
             count(*) OVER (PARTITION BY chat_id) - 1 AS more
           FROM once WHERE twin = 1
         )
         SELECT c.uid, c.title, m.id AS message_id,
           concat(CASE WHEN strpos(m.content, cut.plain) > 1 THEN '…' END, marked.text,
             CASE WHEN right(rtrim(m.content, E' .!?\\n'), length(cut.plain)) <> rtrim(cut.plain, E' .!?\\n') THEN '…' END) AS snippet,
           m.created_at AS updated_at, b.more
         FROM best b JOIN messages m ON m.id = b.id JOIN chats c ON c.id = b.chat_id
           CROSS JOIN LATERAL (SELECT ts_headline('words', m.content, to_tsquery('words', {words}),
             'StartSel=' || chr(2) || ', StopSel=' || chr(3) || ', MaxWords=14, MinWords=7') AS text) AS marked
           CROSS JOIN LATERAL (SELECT translate(marked.text, chr(2) || chr(3), '') AS plain) AS cut
         WHERE b.turn = 1
         ORDER BY b.place, m.id LIMIT {MOST_CHATS}"
    )
    .select_as()
    .await?;
    for found in messages {
        match hits.iter_mut().find(|hit| hit.uid == found.uid) {
            Some(hit) => {
                *hit = Hit {
                    title: std::mem::take(&mut hit.title),
                    ..found
                }
            }
            None => hits.push(found),
        }
    }
    hits.truncate(MOST_CHATS);

    Ok(hits)
}

fn match_query(raw: &str) -> Option<String> {
    let words: Vec<String> = raw
        .split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .take(8)
        .map(|word| format!("{word}:*"))
        .collect();

    (!words.is_empty()).then(|| words.join(" & "))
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
            "глаз:* & OR:* & x:* & NEAR:*"
        );
        assert!(match_query("\"*()").is_none());
    }
}
