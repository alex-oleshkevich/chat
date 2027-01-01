use laravel::prelude::*;
use laravel::{db, lang};

use crate::actions::chats;
use crate::models::{Seat, User};
use crate::support::turn;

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
    let text = summary.text.replace('\0', "");
    laravel::abort_if(text.trim().is_empty(), 422)?;

    turn::write(async |_| {
        chats::ensure_idle(chat_id).await?;
        let changed = db::query!(
            "UPDATE summaries SET text = {text}
             WHERE message_id = {id} AND EXISTS (SELECT 1 FROM messages m WHERE m.id = {id} AND m.chat_id = {chat_id})"
        )
        .update()
        .await?;
        laravel::abort_if(changed == 0, 404)?;
        let outdated = db::query!(
            "WITH RECURSIVE path(id, parent_id, depth) AS (
               SELECT m.id, m.parent_id, 0 FROM chats c JOIN messages m ON m.id = c.head_id WHERE c.id = {chat_id}
               UNION ALL
               SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id
             )
             SELECT EXISTS (SELECT 1 FROM path p JOIN summaries s ON s.message_id = p.id
               WHERE p.depth < (SELECT depth FROM path WHERE id = {id}))"
        )
        .scalar::<bool>()
        .await?
        .unwrap_or(false);
        if outdated {
            laravel::abort!(
                409,
                "{}",
                lang::get!("The chat has a newer summary. Copy your text and correct that one.")
            );
        }

        chats::publish_message(chat_id, id).await
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
