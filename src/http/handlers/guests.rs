use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;
use serde_json::json;

use crate::actions::artifacts::{self, Artifact};
use crate::actions::cards;
use crate::actions::chats::{self, ArtifactLink, MessageCard, SourceLink};
use crate::actions::files::{self, FileCard, StoredFile};
use crate::http::handlers::artifacts::{Paper, Purpose, Wanted, export, sandboxed};
use crate::http::handlers::files::{View, respond};
use crate::support::clock::now_ms;

#[derive(db::FromRow)]
struct Opened {
    chat_id: i64,
    title: String,
    with_files: bool,
    until: Option<i64>,
    live: bool,
    updated_at: i64,
}

/// What a guest sees. The rest of a message, such as its cost, steps and memory, never leaves the server.
#[derive(Serialize)]
struct Shown {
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
    artifacts: Vec<ArtifactLink>,
    cards: Vec<serde_json::Value>,
}

async fn find(token: &str) -> laravel::Result<Opened> {
    let now = now_ms();

    db::query!(
        "SELECT l.chat_id, c.title, l.with_files, CASE WHEN l.live THEN c.head_id ELSE l.message_id END AS until, l.live,
           CASE WHEN l.live THEN c.updated_at ELSE l.created_at END AS updated_at
         FROM chat_links l JOIN chats c ON c.id = l.chat_id JOIN users u ON u.id = c.user_id AND u.blocked_at IS NULL
         WHERE l.token = {token} AND l.expires_at > {now} AND c.deleted_at IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

impl Opened {
    async fn messages(&self) -> laravel::Result<Vec<MessageCard>> {
        match self.until {
            Some(until) => chats::path(self.chat_id, until, 2_000).await,
            None => Ok(Vec::new()),
        }
    }
}

pub async fn show(Params(token): Params<String>) -> laravel::Result<Page> {
    let opened = find(&token).await?;
    let room = chats::is_room(opened.chat_id).await?;
    let site = laravel::config().app.url.trim_end_matches('/').to_owned();
    let messages: Vec<Shown> = opened
        .messages()
        .await?
        .into_iter()
        .map(|message| {
            let (files, hidden) = if opened.with_files {
                (message.files, 0)
            } else {
                let made: Vec<FileCard> = message
                    .files
                    .iter()
                    .filter(|file| file.origin == "generated")
                    .cloned()
                    .collect();
                let hidden = message.files.len() - made.len();

                (made, hidden)
            };

            Shown {
                id: message.id,
                role: message.role,
                content: message.content,
                author: message.author.filter(|_| room),
                model_name: message.model_name,
                created_at: message.created_at,
                files,
                hidden_files: hidden,
                // Finds in the owner's other chats and files are nobody else's business.
                sources: message
                    .sources
                    .into_iter()
                    .filter(|source| !source.url.starts_with(&site))
                    .collect(),
                artifacts: message.artifacts,
                cards: cards::of_steps(message.steps.iter().filter_map(|step| step.detail.as_ref())),
            }
        })
        .collect();

    Ok(inertia::render(
        "Guest",
        props! { token => token, chat => json!({ "title": opened.title, "live": opened.live, "updated_at": opened.updated_at }), messages },
    ))
}

async fn file_of(token: &str, uid: &str) -> laravel::Result<StoredFile> {
    let opened = find(token).await?;
    for message in opened.messages().await? {
        let shown = message
            .files
            .iter()
            .any(|file| file.uid == uid && (opened.with_files || file.origin == "generated"));
        if shown {
            return files::of_message(message.id)
                .await?
                .into_iter()
                .find(|file| file.uid == uid)
                .or_abort(404);
        }
    }

    Err(laravel::abort(404))
}

pub async fn file(
    Params((token, uid)): Params<(String, String)>,
    Query(view): Query<View>,
) -> laravel::Result<Response> {
    respond(file_of(&token, &uid).await?, &view).await
}

async fn artifact_of(token: &str, uid: &str) -> laravel::Result<Artifact> {
    let opened = find(token).await?;
    // A copy shows the version the guest reads about, not what was changed later.
    let number = opened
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

pub async fn artifact(Params((token, uid)): Params<(String, String)>) -> laravel::Result<Json<serde_json::Value>> {
    let found = artifact_of(&token, &uid).await?;

    Ok(Json(
        json!({ "uid": found.uid, "title": found.title, "kind": found.kind, "content": found.content }),
    ))
}

pub async fn raw(
    Params((token, uid)): Params<(String, String)>,
    Query(paper): Query<Paper>,
) -> laravel::Result<Response> {
    sandboxed(artifact_of(&token, &uid).await?, Purpose::look_or_print(paper.print)).await
}

pub async fn download(
    Params((token, uid)): Params<(String, String)>,
    Query(wanted): Query<Wanted>,
) -> laravel::Result<Response> {
    export(artifact_of(&token, &uid).await?, &wanted.format).await
}
