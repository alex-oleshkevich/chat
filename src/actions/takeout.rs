use std::io::Write;
use std::sync::{Arc, Mutex, PoisonError};

use laravel::http::Sender;
use laravel::{db, lang};
use serde::Serialize;
use zip::write::{SimpleFileOptions, StreamWriter, ZipWriter};

use crate::actions::artifacts::Artifact;
use crate::actions::files::{self, StoredFile};
use crate::actions::loops;
use crate::actions::memory::Memory;
use crate::actions::{exports, folders, skills};
use crate::models::{Seat, User};

const LONGEST_NAME: usize = 80;

#[derive(Clone, Default)]
struct Pipe(Arc<Mutex<Vec<u8>>>);

impl Pipe {
    fn take(&self) -> Vec<u8> {
        std::mem::take(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

impl Write for Pipe {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .extend_from_slice(bytes);

        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// An archive that leaves while it is written, so its size does not matter.
struct Parcel {
    zip: ZipWriter<StreamWriter<Pipe>>,
    pipe: Pipe,
    sender: Sender,
    count: usize,
}

impl Parcel {
    fn new(sender: Sender) -> Self {
        let pipe = Pipe::default();

        Self {
            zip: ZipWriter::new_stream(pipe.clone()),
            pipe,
            sender,
            count: 0,
        }
    }

    async fn add(&mut self, path: &str, bytes: &[u8]) -> laravel::Result<()> {
        self.zip.start_file(path, SimpleFileOptions::default())?;
        self.zip.write_all(bytes)?;

        self.sender.send(self.pipe.take()).await
    }

    /// The number keeps things with one name apart.
    async fn put(&mut self, folder: &str, name: &str, ending: &str, bytes: &[u8]) -> laravel::Result<()> {
        self.count += 1;
        let name: String = exports::file_name(name).chars().take(LONGEST_NAME).collect();
        let dot = if ending.is_empty() { "" } else { "." };

        self.add(
            &format!("{folder}/{:04} {}{dot}{ending}", self.count, name.trim()),
            bytes,
        )
        .await
    }
}

#[derive(Serialize, db::FromRow)]
struct Line {
    id: i64,
    parent_id: Option<i64>,
    role: String,
    model: Option<String>,
    content: String,
    created_at: i64,
}

/// Sends everything the person has in this workspace.
pub async fn send(user: &User, seat: &Seat, sender: Sender) -> laravel::Result<()> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let mut parcel = Parcel::new(sender);

    let chats: Vec<(i64, String, Option<i64>, i64)> = db::query!(
        "SELECT id, title, head_id, created_at FROM chats
         WHERE user_id = {user_id} AND workspace_id = {workspace_id} AND deleted_at IS NULL AND kind = 'chat' AND NOT temporary ORDER BY created_at"
    )
    .select_as()
    .await?;
    for (id, title, head_id, created_at) in chats {
        let lines: Vec<Line> = db::query!(
            "SELECT id, parent_id, role, model_name AS model, content, created_at FROM messages
             WHERE chat_id = {id} AND status <> 'streaming' ORDER BY id"
        )
        .select_as()
        .await?;
        parcel
            .put(
                "chats",
                &title,
                "md",
                exports::markdown_of(id, &title, head_id).await?.as_bytes(),
            )
            .await?;
        let whole = serde_json::json!({ "title": title, "created_at": created_at, "messages": lines });
        parcel
            .put("chats-json", &title, "json", &serde_json::to_vec_pretty(&whole)?)
            .await?;
    }

    let made: Vec<(i64, i64)> = db::query!(
        "SELECT a.id, v.number FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id
         WHERE a.user_id = {user_id} AND a.workspace_id = {workspace_id} AND a.deleted_at IS NULL
           AND coalesce(a.chat_id, 0) NOT IN (SELECT id FROM chats WHERE temporary) ORDER BY a.id, v.number DESC"
    )
    .select_as()
    .await?;
    let mut newest = None;
    for (id, number) in made {
        // Their texts may take more memory than the server has, so only one is held at a time.
        let artifact: Option<Artifact> = db::query!(
            "SELECT a.id, a.workspace_id, a.uid, a.kind, a.title, a.access, a.starred, NULL AS chat_uid, NULL AS token, true AS mine,
               v.number, v.content, a.updated_at FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id
             WHERE a.id = {id} AND v.number = {number}"
        )
        .select_one_as()
        .await?;
        let Some(artifact) = artifact else { continue };
        let (bytes, ending) = exports::artifact(&artifact, "").await?;
        if newest.replace(artifact.id) == Some(artifact.id) {
            let name = format!("{} v{}", artifact.title, artifact.number);
            parcel.put("made-here/versions", &name, ending, &bytes).await?;
        } else {
            parcel.put("made-here", &artifact.title, ending, &bytes).await?;
        }
    }

    let stored: Vec<StoredFile> = db::query!(
        "SELECT id, uid, name, mime, kind, bytes, width, height, origin, NULL AS text, note FROM files
         WHERE user_id = {user_id} AND workspace_id = {workspace_id} AND deleted_at IS NULL
           AND coalesce(chat_id, 0) NOT IN (SELECT id FROM chats WHERE temporary) ORDER BY id"
    )
    .select_as()
    .await?;
    for file in stored {
        // One lost file must not take the rest away from the person.
        match files::bytes(&file).await {
            Ok(bytes) => parcel.put("files", &file.name, "", &bytes).await?,
            Err(error) => tracing::warn!(%error, file = file.uid, "a file is missing in an export"),
        }
    }

    for skill in skills::all(user, seat).await?.into_iter().filter(|skill| skill.mine) {
        let text = format!("# {}\n\n{}\n\n{}\n", skill.title, skill.about, skill.instructions);
        parcel.put("skills", &skill.title, "md", text.as_bytes()).await?;
    }
    let loops: Vec<(String, String, String)> = db::query!(
        "SELECT title, prompt, filled FROM loops WHERE user_id = {user_id} AND workspace_id = {workspace_id} AND deleted_at IS NULL ORDER BY id"
    )
    .select_as()
    .await?;
    for (title, prompt, filled) in loops {
        let filled = loops::filled_words(&serde_json::from_str(&filled)?);
        let text = format!("# {title}\n\n{prompt}\n\n{filled}");
        let text = format!("{}\n", text.trim_end());
        parcel.put("tasks", &title, "md", text.as_bytes()).await?;
    }
    for folder in folders::written(user_id, workspace_id).await? {
        let mut text = format!("# {}\n", folder.name);
        for (part, words) in [
            (lang::get!("Rules for answers"), folder.instructions),
            (lang::get!("Memory of the folder"), folder.memory),
        ] {
            if !words.is_empty() {
                text.push_str(&format!("\n## {part}\n\n{words}\n"));
            }
        }
        parcel.put("folders", &folder.name, "md", text.as_bytes()).await?;
    }
    let memory = Memory::of(user, seat).await?;
    for (name, text) in [
        (lang::get!("Memory"), memory.text),
        (lang::get!("How to answer you"), memory.instructions),
    ] {
        if !text.is_empty() {
            parcel.add(&format!("{name}.md"), text.as_bytes()).await?;
        }
    }

    let unsent: Vec<(Option<String>, String)> = db::query!(
        "SELECT c.title, w.content FROM (
           SELECT chat_id, content, 1 AS step, id FROM drafts WHERE user_id = {user_id}
           UNION ALL
           SELECT chat_id, question::json ->> 'content', 0, id FROM queued_questions WHERE user_id = {user_id}) w
         LEFT JOIN chats c ON c.id = w.chat_id
         WHERE w.chat_id IS NULL OR (c.deleted_at IS NULL AND (c.workspace_id = {workspace_id} OR c.user_id <> {user_id}) AND NOT c.temporary)
         ORDER BY w.chat_id, w.step, w.id"
    )
    .select_as()
    .await?;
    let unsent: String = unsent
        .iter()
        .map(|(title, words)| {
            let title = title.clone().unwrap_or_else(|| lang::get!("New chat").to_string());

            format!("# {title}\n\n{words}\n\n")
        })
        .collect();
    if !unsent.is_empty() {
        let name = format!("{}.md", lang::get!("Not sent yet"));
        parcel.add(&name, unsent.as_bytes()).await?;
    }

    let Parcel { zip, pipe, sender, .. } = parcel;
    zip.finish()?;

    sender.send(pipe.take()).await
}
