use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::{lang, task};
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

// Paid work runs to its end even when the browser leaves.
pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<Recording>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let mime = form.audio.content_type().map(ToString::to_string).unwrap_or_default();
    let bytes = form.audio.bytes().await?.to_vec();
    let text = task::spawn(async move {
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: None,
            message_id: None,
            origin: "voice",
            kind: "transcription",
        };

        voice::hear(&work, &mime, bytes).await
    })
    .await??;

    Ok(Json(json!({ "text": text })))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(form): Valid<Part>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let answer = chats::message(chat.id, id).await?;
    let parts = voice::parts(&answer.content);
    // While the answer is written its last part still grows, so only the parts before it can be read.
    if answer.status == "streaming" && form.part + 1 >= parts.len() {
        return Ok(Json(json!({ "sound": null, "parts": parts.len() + 1 })));
    }
    let text = parts.get(form.part).or_abort(404)?.clone();
    let letters: Vec<usize> = parts.iter().map(|part| part.chars().count()).collect();
    let sound = task::spawn(async move {
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: Some(chat.id),
            message_id: Some(id),
            origin: "voice",
            kind: "speech",
        };

        voice::speak(&work, id, form.part, &text).await
    })
    .await??;

    Ok(Json(
        json!({ "sound": sound, "parts": parts.len(), "letters": letters }),
    ))
}

#[laravel::input]
#[validate(authenticated)]
pub struct VoiceForm {
    #[validate(required, max_length(100))]
    voice: String,
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Json<voice::Voices>> {
    Ok(Json(voice::voices(user.id).await?))
}

pub async fn update(user: Authenticated<User>, Valid(form): Valid<VoiceForm>) -> laravel::Result<StatusCode> {
    voice::choose_voice(user.id, &form.voice).await?;

    Ok(StatusCode::NO_CONTENT)
}

/// Says a short phrase in the voice of the person, because the names of voices tell nothing.
pub async fn sample(Authenticated(user): Authenticated<User>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let phrase = lang::get!("Hello! This is how I will read the answers to you.").to_string();
    let (sound, mime) = task::spawn(async move {
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: None,
            message_id: None,
            origin: "voice",
            kind: "speech",
        };

        voice::sound(&work, &phrase).await
    })
    .await??;

    Ok(Json(json!({ "sound": voice::playable(&sound, mime) })))
}
