use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{Seat, User};

const PAGE: i64 = 60;

#[laravel::query]
pub struct Shelf {
    #[default]
    q: String,
    #[default]
    kind: String,
    #[default]
    starred: bool,
    #[default]
    page: i64,
}

#[derive(Serialize, db::FromRow)]
pub struct Item {
    uid: String,
    name: String,
    kind: String,
    is_artifact: bool,
    starred: bool,
    width: Option<i64>,
    height: Option<i64>,
    bytes: i64,
    start: Option<String>,
    chat_uid: Option<String>,
    chat_title: Option<String>,
    updated_at: i64,
}

/// One page of the library and whether there is another one.
pub async fn items(user: &User, shelf: &Shelf) -> laravel::Result<(Vec<Item>, bool)> {
    let seat = Seat::of(user).await?;
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let (text, kind, starred) = (shelf.q.trim().to_lowercase(), &shelf.kind, shelf.starred);
    let offset = shelf.page.max(0) * PAGE;
    let more = PAGE + 1;

    // strpos on lowered text also finds Cyrillic words when the person types them in lower case.
    let mut items: Vec<Item> = db::query!(
        "SELECT i.*, c.uid AS chat_uid, c.title AS chat_title FROM (
           SELECT f.uid, f.name, f.kind, false AS is_artifact, f.starred, f.width, f.height, f.bytes, substr(f.text, 1, 300) AS start,
             f.chat_id, f.created_at AS updated_at, f.name || ' ' || coalesce(f.prompt, '') || ' ' || coalesce(f.text, '') AS words,
             CASE WHEN f.kind IN ('image','video','audio') THEN f.kind ELSE 'document' END AS shelf
           FROM files f WHERE f.user_id = {user_id} AND f.workspace_id = {workspace_id} AND f.deleted_at IS NULL
           UNION ALL
           SELECT a.uid, a.title, a.kind, true, a.starred, NULL, NULL, length(v.content), substr(v.content, 1, 300), a.chat_id,
             a.updated_at, a.title || ' ' || v.content, 'artifact'
           FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id
             AND v.number = (SELECT max(number) FROM artifact_versions WHERE artifact_id = a.id)
           WHERE a.user_id = {user_id} AND a.workspace_id = {workspace_id} AND a.deleted_at IS NULL) i
         LEFT JOIN chats c ON c.id = i.chat_id AND c.deleted_at IS NULL
         WHERE coalesce(i.chat_id, 0) NOT IN (SELECT id FROM chats WHERE temporary) AND ({kind} = '' OR i.shelf = {kind}) AND (NOT {starred} OR i.starred)
           AND ({text} = '' OR strpos(lower(i.words), {text}) > 0 OR strpos(i.words, {shelf.q}) > 0)
         ORDER BY i.updated_at DESC LIMIT {more} OFFSET {offset}"
    )
    .select_as()
    .await?;
    let has_more = items.len() > usize::try_from(PAGE)?;
    items.truncate(usize::try_from(PAGE)?);

    Ok((items, has_more))
}

pub async fn index(user: Authenticated<User>, Query(shelf): Query<Shelf>) -> laravel::Result<Page> {
    let (items, has_more) = items(&user, &shelf).await?;

    Ok(inertia::render(
        "Library",
        props! { items, has_more, q => shelf.q, kind => shelf.kind, starred => shelf.starred, page => shelf.page },
    ))
}
