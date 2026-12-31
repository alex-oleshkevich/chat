use laravel::db;
use laravel::prelude::*;

use crate::actions::chats;
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct Summary {
    #[validate(required, max_length(30_000))]
    text: String,
}

/// Only the owner: these words stand for the beginning of the chat for every model asked here.
pub async fn update(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(summary): Valid<Summary>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat_id = chats::own(&user, &seat, &uid).await?.id;

    db::transaction(async |_| {
        chats::ensure_idle(chat_id).await?;
        let changed = db::query!(
            "UPDATE summaries SET text = {summary.text}
             WHERE message_id = {id} AND EXISTS (SELECT 1 FROM messages m WHERE m.id = {id} AND m.chat_id = {chat_id})"
        )
        .update()
        .await?;
        laravel::abort_if(changed == 0, 404)?;

        chats::publish_message(chat_id, id).await
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
