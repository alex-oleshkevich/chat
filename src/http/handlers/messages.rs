use laravel::db;
use laravel::prelude::*;

use crate::actions::{answers, chats};
use crate::models::{AiModel, Seat, User};

#[laravel::query]
pub struct Older {
    before: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewMessage {
    #[validate(required, min_length(8), max_length(64))]
    client_id: String,
    #[validate(required, max_length(400_000))]
    content: String,
    model_id: Option<i64>,
    /// The edited message: the new text becomes another version next to it.
    replaces: Option<i64>,
}

pub async fn index(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(query): Query<Older>,
) -> laravel::Result<Json<chats::Page>> {
    let seat = Seat::of(&user).await?;

    let page = db::transaction(async |_| {
        let chat = chats::find(&user, &seat, &uid).await?;

        chats::page(&chat, query.before, None).await
    })
    .await?;

    Ok(Json(page))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<NewMessage>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;

    answers::launch(async move {
        db::transaction(async |_| {
            let chat = chats::find(&user, &seat, &uid).await?;
            let NewMessage {
                client_id,
                content,
                model_id,
                replaces,
            } = &form;
            let chat_id = chat.id;

            let known = db::query!("SELECT id FROM messages WHERE chat_id = {chat_id} AND client_id = {client_id}")
                .scalar::<i64>()
                .await?;
            if known.is_some() {
                return Ok((StatusCode::NO_CONTENT, None));
            }

            chats::ensure_idle(chat_id).await?;
            let parent = match replaces {
                Some(old) => {
                    let old = chats::message(chat_id, *old).await?;
                    laravel::abort_unless(old.role == "user", 404)?;
                    old.parent_id
                }
                None => chat.head_id,
            };
            let model = AiModel::pick(model_id.or(chat.model_id)).await?;
            let question_id = chats::ask(chat_id, parent, client_id, content).await?;
            let run = answers::begin(&user, &seat, chat_id, question_id, model).await?;

            Ok((StatusCode::NO_CONTENT, Some(run)))
        })
        .await
    })
    .await
}

pub async fn open(user: Authenticated<User>, Params((uid, id)): Params<(String, i64)>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;

    chats::open_version(chat.id, id).await?;

    Ok(StatusCode::NO_CONTENT)
}
