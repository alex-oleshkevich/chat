use laravel::db;
use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::{lang, storage};
use tokio::sync::Semaphore;

use crate::actions::files::{self, FileCard, FileKind, Origin};
use crate::actions::plans;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

/// A file is held in memory while it is read, so only so many megabytes are at once and the rest wait on the disk.
static HELD_MEGABYTES: Semaphore = Semaphore::const_new(64);

const POLICY: &str = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'";

#[laravel::input]
#[validate(authenticated)]
pub struct Upload {
    #[validate(required, max_kilobytes(51_200))]
    file: UploadedFile,
    /// The picture this one was made from.
    parent: Option<String>,
    with_question: Option<bool>,
}

#[laravel::query]
pub struct View {
    #[default]
    download: bool,
    #[default]
    small: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct FilePatch {
    #[validate(max_length(200))]
    name: Option<String>,
    starred: Option<bool>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<Upload>,
) -> laravel::Result<Json<FileCard>> {
    let seat = Seat::of(&user).await?;
    let parent = match &form.parent {
        Some(uid) => Some(files::find(&user, uid).await?.id),
        None => None,
    };
    let (name, detected) = (
        form.file.client_name().to_owned(),
        form.file.content_type().map(ToString::to_string),
    );
    let _held = HELD_MEGABYTES
        .acquire_many(u32::try_from(form.file.size().div_ceil(1024 * 1024))?)
        .await?;
    let bytes = form.file.bytes().await?;
    if bytes.is_empty() {
        laravel::abort!(422, "{}", lang::get!("The file is empty."));
    }
    let origin = Origin {
        parent_id: parent,
        edited: parent.is_some(),
        with_question: form.with_question.unwrap_or(false),
        ..Origin::default()
    };

    Ok(Json(
        files::store(&user, &seat, &name, detected.as_deref(), bytes, origin)
            .await?
            .card(),
    ))
}

pub async fn show(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(view): Query<View>,
) -> laravel::Result<Response> {
    respond(files::find(&user, &uid).await?, &view).await
}

pub async fn respond(file: files::StoredFile, view: &View) -> laravel::Result<Response> {
    let safe = !matches!(file.kind, FileKind::Other | FileKind::Sheet | FileKind::Document);

    let response = if view.download || !safe {
        storage::download(&file.path())?.name(&file.name).into_response()
    } else if view.small && file.kind == FileKind::Image {
        storage::response(&files::preview(&file).await?)?.into_response()
    } else {
        storage::response(&file.path())?.name(&file.name).into_response()
    };
    let mime = match (view.small, response.headers().get("content-type")) {
        (true, Some(found)) if file.kind == FileKind::Image => found.to_str().unwrap_or_default().to_owned(),
        _ => file.mime.clone(),
    };

    Ok(response.with_headers([
        ("content-type", mime.as_str()),
        ("content-security-policy", POLICY),
        ("x-content-type-options", "nosniff"),
        ("cache-control", "private, max-age=31536000, immutable"),
    ]))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(patch): Valid<FilePatch>,
) -> laravel::Result<StatusCode> {
    let user_id = user.id;
    let name = patch.name.as_deref().map(str::trim).filter(|name| !name.is_empty());

    let changed = db::query!(
        "UPDATE files SET name = coalesce({name}, name), starred = coalesce({patch.starred}, starred)
         WHERE uid = {uid} AND user_id = {user_id} AND deleted_at IS NULL
           AND workspace_id IN (SELECT workspace_id FROM members WHERE user_id = {user_id} AND disabled_at IS NULL)"
    )
    .update()
    .await?;
    laravel::abort_if(changed == 0, 404)?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let (user_id, now) = (user.id, now_ms());

    let changed = db::query!(
        "UPDATE files SET deleted_at = {now} WHERE uid = {uid} AND user_id = {user_id} AND deleted_at IS NULL
           AND workspace_id IN (SELECT workspace_id FROM members WHERE user_id = {user_id} AND disabled_at IS NULL)"
    )
    .update()
    .await?;
    laravel::abort_if(changed == 0, 404)?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn restore(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let user_id = user.id;

    turn::write(async |_| {
        let restored = db::query!(
            "UPDATE files SET deleted_at = NULL WHERE uid = {uid} AND user_id = {user_id}
               AND workspace_id IN (SELECT workspace_id FROM members WHERE user_id = {user_id} AND disabled_at IS NULL)"
        )
        .update()
        .await?;
        laravel::abort_if(restored == 0, 404)?;

        plans::check_space(user_id, 0).await
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
