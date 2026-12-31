use laravel::container::Inject;
use laravel::db;
use laravel::prelude::*;

use crate::actions::answers::{self, Terms};
use crate::actions::researches::{self, Asked, Wish};
use crate::actions::{chats, comparisons};
use crate::models::{AiModel, Seat, User};
use crate::support::live::Live;
use crate::support::turn;

#[laravel::input]
#[validate(authenticated)]
pub struct Retry {
    model_id: Option<i64>,
    /// Only for another answer to a research, so pressing twice does not start it twice.
    #[validate(min_length(8), max_length(64))]
    client_id: Option<String>,
    research: Option<Wish>,
    /// The report to go on from.
    continues: Option<i64>,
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
        turn::write(async |_| {
            if let Some(client_id) = &form.client_id
                && researches::is_known(user.id, client_id).await?
            {
                return Ok((StatusCode::NO_CONTENT, None));
            }
            let chat = chats::to_write(&user, &seat, &uid).await?;
            let seat = chats::payer(&user, &chat).await?;
            let message = chats::message(chat.id, id).await?;
            if form.model_id.is_none()
                && let Some(run) = comparisons::again(&user, &seat, chat.id, &message, chat.web).await?
            {
                return Ok((StatusCode::NO_CONTENT, Some(run)));
            }
            let question_id = if message.role == "assistant" {
                message.parent_id.or_abort(404)?
            } else {
                message.id
            };
            let compared = message.comparison.as_ref().and(message.model_id);
            let model = AiModel::pick(form.model_id.or(compared).or(chat.model_id)).await?;
            let terms = Terms {
                free: form.free,
                research: Asked {
                    wish: form.research.clone().unwrap_or_default(),
                    client_id: form.client_id.clone(),
                    continues: form.continues,
                },
                ..Terms::chat(chat.web)
            };
            let run = answers::begin(&user, &seat, chat.id, question_id, model, terms).await?;
            // Another model was asked for one answer, not for the rest of the chat.
            db::query!("UPDATE chats SET model_id = {chat.model_id} WHERE id = {chat.id}")
                .update()
                .await?;

            Ok((StatusCode::NO_CONTENT, Some(run)))
        })
        .await
    })
    .await
}

#[laravel::query]
pub struct Which {
    /// One of several answers. Without it all of them stop.
    id: Option<i64>,
}

pub async fn destroy(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(which): Query<Which>,
    live: Inject<Live>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;

    for answer_id in chats::active_answers(chat.id).await? {
        if which.id.is_none_or(|id| id == answer_id) {
            live.stop(answer_id);
        }
    }

    Ok(StatusCode::NO_CONTENT)
}
