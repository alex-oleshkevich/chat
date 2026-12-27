use laravel::http::UploadedFile;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{db, task};
use serde::Serialize;

use crate::actions::charges::Work;
use crate::actions::files::{self, FileCard, FileKind};
use crate::actions::photos::{self, Change};
use crate::models::{AiModel, Job, Seat, User};

#[derive(Serialize, db::FromRow)]
struct Version {
    uid: String,
    name: String,
    /// What was asked of the model. Work done by hand has no words.
    prompt: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ChangeForm {
    change: Change,
    #[validate(max_length(2000))]
    words: Option<String>,
    #[validate(max_kilobytes(2_048))]
    place: Option<UploadedFile>,
}

pub async fn show(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let photo = files::find(&user, &uid).await?;
    laravel::abort_if(photo.kind != FileKind::Image, 404)?;
    let (id, user_id) = (photo.id, user.id);
    let versions: Vec<Version> = db::query!(
        "WITH RECURSIVE older(id, parent_id) AS (
           SELECT id, parent_id FROM files WHERE id = {id}
           UNION SELECT f.id, f.parent_id FROM older o JOIN files f ON f.id = o.parent_id
         ), line(id) AS (
           SELECT min(id) FROM older
           UNION SELECT f.id FROM line l JOIN files f ON f.parent_id = l.id
         )
         SELECT f.uid, f.name, f.prompt FROM line l JOIN files f ON f.id = l.id
         WHERE f.deleted_at IS NULL AND f.kind = 'image' AND (f.user_id = {user_id} OR f.id = {id}) ORDER BY f.id"
    )
    .select_as()
    .await?;

    Ok(inertia::render(
        "Photo",
        props! {
            photo => photo.card(),
            versions,
            draws => AiModel::job_for(user.id, Job::ImageEdit).await.is_ok(),
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<ChangeForm>,
) -> laravel::Result<Json<FileCard>> {
    let photo = files::find(&user, &uid).await?;
    laravel::abort_if(photo.kind != FileKind::Image, 404)?;
    let words = form.words.unwrap_or_default();
    let painted = match form.place {
        Some(place) => Some(place.bytes().await?.to_vec()),
        None => None,
    };

    // A closed page must not lose a picture that is already paid for.
    let made = task::spawn(async move {
        let seat = Seat::of(&user).await?;
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: None,
            message_id: None,
            origin: "photo",
            kind: "image",
        };

        photos::change(&work, photo, form.change, words.trim(), painted).await
    })
    .await??;

    Ok(Json(made.card()))
}
