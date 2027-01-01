use std::collections::HashMap;

use laravel::prelude::*;
use laravel::{db, lang, str};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::artifacts::{self, Artifact};
use crate::actions::chats::{self, ArtifactLink, MessageCard, SourceLink};
use crate::actions::files::{self, FileCard, Origin, StoredFile};
use crate::actions::{cards, forks, plans};
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const MOST_MESSAGES: i64 = 2_000;

/// A chat behind a link for guests.
#[derive(db::FromRow)]
pub struct Opened {
    pub chat_id: i64,
    pub uid: String,
    pub title: String,
    pub with_files: bool,
    until: Option<i64>,
    pub live: bool,
    pub updated_at: i64,
}

/// What a guest sees. The rest of a message, such as its cost, steps and memory, never leaves the server, and a copy of the
/// chat is made of this alone.
#[derive(Serialize)]
pub struct Shown {
    id: i64,
    role: String,
    content: String,
    author: Option<String>,
    model_name: Option<String>,
    created_at: i64,
    files: Vec<FileCard>,
    /// Files the owner did not open for guests.
    hidden_files: usize,
    sources: Vec<SourceLink>,
    /// A report on a research, which may link only to its sources.
    is_report: bool,
    artifacts: Vec<ArtifactLink>,
    cards: Vec<Value>,
}

pub async fn find(token: &str) -> laravel::Result<Opened> {
    let now = now_ms();

    db::query!(
        "SELECT l.chat_id, c.uid, c.title, l.with_files, CASE WHEN l.live THEN c.head_id ELSE l.message_id END AS until, l.live,
           CASE WHEN l.live THEN c.updated_at ELSE l.created_at END AS updated_at
         FROM chat_links l JOIN chats c ON c.id = l.chat_id JOIN users u ON u.id = c.user_id AND u.blocked_at IS NULL
           JOIN members m ON m.workspace_id = c.workspace_id AND m.user_id = c.user_id AND m.disabled_at IS NULL
         WHERE l.token = {token} AND l.expires_at > {now} AND c.deleted_at IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

impl Opened {
    async fn messages(&self) -> laravel::Result<Vec<MessageCard>> {
        match self.until {
            Some(until) => chats::path(self.chat_id, until, MOST_MESSAGES).await,
            None => Ok(Vec::new()),
        }
    }

    pub async fn shown(&self) -> laravel::Result<Vec<Shown>> {
        let several = chats::has_several_authors(self.chat_id).await?;

        Ok(self
            .messages()
            .await?
            .into_iter()
            .map(MessageCard::without_finds)
            .map(|message| self.show(message, several))
            .collect())
    }

    fn show(&self, message: MessageCard, several: bool) -> Shown {
        let all = message.files.len();
        let files: Vec<FileCard> = message.files.into_iter().filter(|file| self.shows(file)).collect();

        Shown {
            id: message.id,
            role: message.role,
            content: message.content,
            author: message.author.filter(|_| several),
            model_name: message.model_name,
            created_at: message.created_at,
            hidden_files: all - files.len(),
            files,
            sources: message.sources,
            is_report: message.research.is_some(),
            artifacts: message.artifacts,
            cards: cards::of_steps(message.steps.iter().filter_map(|step| step.detail.as_ref())),
        }
    }

    fn shows(&self, file: &FileCard) -> bool {
        self.with_files || file.origin == "generated"
    }

    pub async fn file(&self, uid: &str) -> laravel::Result<StoredFile> {
        for message in self.messages().await? {
            if message.files.iter().any(|file| file.uid == uid && self.shows(file)) {
                return stored(message.id, uid).await;
            }
        }

        Err(laravel::abort(404))
    }

    pub async fn artifact(&self, uid: &str) -> laravel::Result<Artifact> {
        // A copy shows the version the guest reads about, not what was changed later.
        let number = self
            .messages()
            .await?
            .iter()
            .flat_map(|message| &message.artifacts)
            .filter(|artifact| artifact.uid == uid)
            .map(|artifact| artifact.number)
            .max()
            .or_abort(404)?;

        artifacts::version(uid, number).await
    }

    /// Opens a chat of this person with a copy of what the link shows. It has files and artifacts of its own and no way back
    /// to the first chat, so closing the link closes everything else in there.
    pub async fn take(&self, user: &User, seat: &Seat, client_id: &str) -> laravel::Result<String> {
        if let Some(uid) = forks::known(user, client_id).await? {
            return Ok(uid);
        }
        self.refuse_growing().await?;
        let shown = self.shown().await?;
        laravel::abort_if(shown.is_empty(), 404)?;
        let artifacts = last_versions(&shown).await?;
        let mut copies = Copies::default();
        let made = async {
            copies.take(user, seat, &shown, &artifacts).await?;

            turn::write(async |_| self.write(user, seat, client_id, &shown, &artifacts, &copies).await).await
        }
        .await;
        if made.is_err() {
            copies.throw_away().await?;
            // Pressed twice: the first press has made the chat.
            if let Some(uid) = forks::known(user, client_id).await? {
                return Ok(uid);
            }
        }

        made
    }

    async fn refuse_growing(&self) -> laravel::Result<()> {
        if chats::active_answers(self.chat_id).await?.is_empty() || !self.live {
            return Ok(());
        }

        laravel::abort!(
            409,
            "{}",
            lang::get!("An answer is being written here. Try again in a minute.")
        )
    }

    async fn write(
        &self,
        user: &User,
        seat: &Seat,
        client_id: &str,
        shown: &[Shown],
        artifacts: &[(i64, Artifact)],
        copies: &Copies,
    ) -> laravel::Result<String> {
        let (uid, user_id, workspace_id, now) = (
            str::ulid().to_string().to_lowercase(),
            user.id,
            seat.workspace_id,
            now_ms(),
        );
        // All of it is the words of another person: they do not touch the memory and cannot act without a yes.
        let chat_id = db::query!(
            "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, named, strange, heard_strangers, created_at, updated_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {client_id}, {self.title}, true, true, true, {now}, {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;

        let mut parent: Option<i64> = None;
        for message in shown {
            let id = self.write_message(user, chat_id, parent, message, copies).await?;
            for (_, artifact) in artifacts.iter().filter(|(last, _)| *last == message.id) {
                write_artifact(user, seat, chat_id, id, artifact, copies).await?;
            }
            parent = Some(id);
        }
        db::query!(
            "UPDATE chats SET head_id = {parent},
               imported_bytes = (SELECT coalesce(sum(octet_length(content)), 0) FROM messages WHERE chat_id = {chat_id})
             WHERE id = {chat_id}"
        )
        .update()
        .await?;
        let files = serde_json::to_string(&copies.ids())?;
        db::query!(
            "UPDATE files SET chat_id = {chat_id}, deleted_at = NULL WHERE id IN (SELECT value::bigint FROM json_array_elements_text({files}::json))"
        )
        .update()
        .await?;
        plans::check_space(user_id, 0).await?;

        Ok(uid)
    }

    async fn write_message(
        &self,
        user: &User,
        chat_id: i64,
        parent: Option<i64>,
        message: &Shown,
        copies: &Copies,
    ) -> laravel::Result<i64> {
        let user_id = user.id;
        let content = match &message.author {
            Some(author) => format!("{author}: {}", message.content),
            None => message.content.clone(),
        };
        let id = db::query!(
            "INSERT INTO messages (chat_id, parent_id, role, content, status, model_name, taken, created_at, finished_at)
             VALUES ({chat_id}, {parent}, {message.role}, {content}, 'done', {message.model_name}, true, {message.created_at}, {message.created_at}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        chats::index(id).await?;
        for source in &message.sources {
            db::query!(
                "INSERT INTO sources (message_id, number, url, title, text, read_at)
                 VALUES ({id}, {source.number}, {source.url}, {source.title}, '', {message.created_at})"
            )
            .insert()
            .await?;
        }
        for (seq, card) in message.cards.iter().enumerate() {
            let detail = json!({ "card": copies.renamed(&card.to_string()).parse::<Value>()? }).to_string();
            let (seq, call_id, tool) = (i64::try_from(seq)?, format!("card_{seq}"), cards::TOOL);
            db::query!(
                "INSERT INTO message_steps (message_id, call_id, seq, tool, title, status, detail)
                 VALUES ({id}, {call_id}, {seq}, {tool}, '', 'done', {detail})"
            )
            .insert()
            .await?;
        }
        for file in message.files.iter().filter_map(|file| copies.0.get(&file.uid)) {
            files::attach(id, file.id).await?;
        }
        if message.is_report {
            // Without this mark the links that the model made up would open.
            let model_id = AiModel::pick(None).await?.id;
            db::query!(
                "INSERT INTO researches (answer_id, user_id, state, size, most_nano, report_nano, most_minutes, gather_model_id,
                   write_model_id, created_at, finished_at)
                 VALUES ({id}, {user_id}, 'done', 'usual', 0, 0, 0, {model_id}, {model_id}, {message.created_at}, {message.created_at})"
            )
            .insert()
            .await?;
        }

        Ok(id)
    }
}

async fn stored(message_id: i64, uid: &str) -> laravel::Result<StoredFile> {
    files::of_message(message_id)
        .await?
        .into_iter()
        .find(|file| file.uid == uid)
        .or_abort(404)
}

/// The artifacts as the guest sees them, each with the last message that shows it.
async fn last_versions(shown: &[Shown]) -> laravel::Result<Vec<(i64, Artifact)>> {
    let mut last: HashMap<&str, (i64, i64)> = HashMap::new();
    for message in shown {
        for link in &message.artifacts {
            let known = last.entry(&link.uid).or_insert((message.id, link.number));
            if link.number >= known.1 {
                *known = (message.id, link.number);
            }
        }
    }
    let mut found = Vec::with_capacity(last.len());
    for (uid, (message_id, number)) in last {
        found.push((message_id, artifacts::version(uid, number).await?));
    }
    found.sort_by_key(|(_, artifact)| artifact.id);

    Ok(found)
}

async fn write_artifact(
    user: &User,
    seat: &Seat,
    chat_id: i64,
    message_id: i64,
    artifact: &Artifact,
    copies: &Copies,
) -> laravel::Result<()> {
    let (uid, user_id, workspace_id, now) = (
        str::ulid().to_string().to_lowercase(),
        user.id,
        seat.workspace_id,
        now_ms(),
    );
    let content = copies.renamed(&artifact.content);
    let id = db::query!(
        "INSERT INTO artifacts (uid, workspace_id, user_id, chat_id, kind, title, created_at, updated_at)
         VALUES ({uid}, {workspace_id}, {user_id}, {chat_id}, {artifact.kind}, {artifact.title}, {now}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;
    db::query!(
        "INSERT INTO artifact_versions (artifact_id, number, content, note, author, message_id, created_at)
         VALUES ({id}, 1, {content}, '', '', {message_id}, {now})"
    )
    .insert()
    .await?;

    Ok(())
}

/// The files of the new owner by the ids of the old ones.
#[derive(Default)]
struct Copies(HashMap<String, StoredFile>);

impl Copies {
    async fn take(
        &mut self,
        user: &User,
        seat: &Seat,
        shown: &[Shown],
        artifacts: &[(i64, Artifact)],
    ) -> laravel::Result<()> {
        let mut pictures = Vec::new();
        for (_, artifact) in artifacts {
            pictures.extend(artifacts::pictured(artifact).await?);
        }
        // Copying keeps each file once by its uid, and the first copy wins, so the room counts the same files.
        let mut room: HashMap<&str, i64> = HashMap::new();
        for card in shown.iter().flat_map(|message| &message.files) {
            room.entry(card.uid.as_str()).or_insert(card.bytes);
        }
        for file in &pictures {
            room.entry(file.uid.as_str()).or_insert(file.bytes);
        }
        plans::check_space(user.id, room.values().sum()).await?;

        for message in shown {
            for card in &message.files {
                if !self.0.contains_key(&card.uid) {
                    let file = stored(message.id, &card.uid).await?;
                    let bytes = files::bytes(&file).await?;
                    self.keep(user, seat, &file, &file.name, &file.mime, bytes).await?;
                }
            }
        }
        for file in &pictures {
            if !self.0.contains_key(&file.uid) {
                // A guest sees this picture only as it stands in the page: without its name, and the whole one may be hidden.
                let (mime, bytes) = files::for_page(file).await?;
                let name = mime.replace('/', ".");
                self.keep(user, seat, file, &name, mime, bytes).await?;
            }
        }

        Ok(())
    }

    async fn keep(
        &mut self,
        user: &User,
        seat: &Seat,
        file: &StoredFile,
        name: &str,
        mime: &str,
        bytes: Vec<u8>,
    ) -> laravel::Result<()> {
        let made = file.origin == "generated";
        let origin = Origin {
            // Guests do not see the words a picture was made by.
            prompt: made.then(String::new),
            with_question: !made,
            taken: true,
            ..Origin::default()
        };
        // A text has no signature, so it is known by its name.
        let detected = Some(mime).filter(|mime| !mime.starts_with("text/"));
        let copy = files::store(user, seat, name, detected, bytes, origin).await?;
        self.0.insert(file.uid.clone(), copy);

        Ok(())
    }

    fn ids(&self) -> Vec<i64> {
        self.0.values().map(|file| file.id).collect()
    }

    fn renamed(&self, text: &str) -> String {
        self.0
            .iter()
            .fold(text.to_owned(), |text, (old, file)| text.replace(old, &file.uid))
    }

    /// A commit whose reply was lost may have kept the chat, and its files are out of the trash then.
    async fn throw_away(&self) -> laravel::Result<()> {
        let ids = serde_json::to_string(&self.ids())?;
        // The lock waits for a commit that is still on its way.
        let left: Vec<String> = turn::write(async |_| {
            db::query!(
                "SELECT uid FROM files WHERE deleted_at IS NOT NULL AND id IN (SELECT value::bigint FROM json_array_elements_text({ids}::json))"
            )
            .select_as()
            .await
        })
        .await?;
        for uid in left {
            files::erase(&uid).await?;
        }

        Ok(())
    }
}
