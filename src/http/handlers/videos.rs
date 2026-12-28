use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::files::{self, FileKind};
use crate::models::User;

#[derive(Serialize, db::FromRow)]
struct Other {
    uid: String,
    name: String,
}

pub async fn show(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let video = files::find(&user, &uid).await?;
    laravel::abort_unless(matches!(video.kind, FileKind::Video | FileKind::Audio), 404)?;
    let (id, user_id, kind) = (video.id, user.id, video.kind);
    let others: Vec<Other> = db::query!(
        "SELECT uid, name FROM files
         WHERE user_id = {user_id} AND kind = {kind} AND deleted_at IS NULL AND id <> {id}
           AND coalesce(chat_id, 0) NOT IN (SELECT id FROM chats WHERE temporary)
         ORDER BY id DESC LIMIT 30"
    )
    .select_as()
    .await?;

    Ok(inertia::render("Video", props! { video => video.card(), others }))
}
