use laravel::container::Inject;
use laravel::db;
use laravel::prelude::*;

use crate::actions::answers::{self, Terms};
use crate::actions::chats;
use crate::models::{AiModel, Seat, User};
use crate::support::live::Live;

#[laravel::input]
#[validate(authenticated)]
pub struct Retry {
    model_id: Option<i64>,
    /// The person knows that a free model answers because their plan is used up.
    #[serde(default)]
    free: bool,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(form): Valid<Retry>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;

    answers::launch(async move {
        db::transaction(async |_| {
            let chat = chats::to_write(&user, &seat, &uid).await?;
            let seat = chats::payer(&user, &chat).await?;
            let message = chats::message(chat.id, id).await?;
            let question_id = if message.role == "assistant" {
                message.parent_id.or_abort(404)?
            } else {
                message.id
            };
            let model = AiModel::pick(form.model_id.or(chat.model_id)).await?;
            let terms = Terms {
                free: form.free,
                ..Terms::chat(chat.web)
            };
            let run = answers::begin(&user, &seat, chat.id, question_id, model, terms).await?;

            Ok((StatusCode::NO_CONTENT, Some(run)))
        })
        .await
    })
    .await
}

pub async fn destroy(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    live: Inject<Live>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;

    if let Some(answer_id) = chats::active_answer(chat.id).await? {
        live.stop(answer_id);
    }

    Ok(StatusCode::NO_CONTENT)
}
