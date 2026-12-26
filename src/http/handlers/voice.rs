use laravel::http::UploadedFile;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::charges::Work;
use crate::actions::{chats, voice};
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct Recording {
    #[validate(required, max_kilobytes(5_120))]
    audio: UploadedFile,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Part {
    part: usize,
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<Recording>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let work = Work {
        user: &user,
        seat: &seat,
        chat_id: None,
        message_id: None,
        origin: "voice",
        kind: "transcription",
    };
    let mime = form.audio.content_type().map(ToString::to_string).unwrap_or_default();
    let bytes = form.audio.bytes().await?.to_vec();

    Ok(Json(json!({ "text": voice::hear(&work, &mime, bytes).await? })))
}

pub async fn show(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(form): Valid<Part>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let parts = voice::parts(&chats::message(chat.id, id).await?.content);
    let text = parts.get(form.part).or_abort(404)?;
    let work = Work {
        user: &user,
        seat: &seat,
        chat_id: Some(chat.id),
        message_id: Some(id),
        origin: "voice",
        kind: "speech",
    };

    Ok(Json(
        json!({ "sound": voice::speak(&work, text).await?, "parts": parts.len() }),
    ))
}
