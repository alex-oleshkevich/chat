use laravel::db;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::actions::chats;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

/// Ready words only: what a person would write here may tell about a chat that nobody else may read.
#[derive(Clone, Copy, Deserialize, Serialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    Wrong,
    Missed,
    Long,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Rating {
    good: bool,
    reason: Option<Reason>,
}

pub async fn update(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(rating): Valid<Rating>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let answer = chats::message(chats::find(&user, &seat, &uid).await?.id, id).await?;
    laravel::abort_if(answer.role != "assistant" || answer.status == "streaming", 422)?;
    let (user_id, now, good) = (user.id, now_ms(), rating.good);
    let reason = rating.reason.filter(|_| !good);

    db::query!(
        "INSERT INTO ratings (message_id, user_id, good, reason, created_at) VALUES ({id}, {user_id}, {good}, {reason}, {now})
         ON CONFLICT (message_id, user_id) DO UPDATE SET good = excluded.good, reason = excluded.reason, created_at = excluded.created_at"
    )
    .insert()
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let answer_id = chats::message(chats::find(&user, &seat, &uid).await?.id, id).await?.id;
    let user_id = user.id;

    db::query!("DELETE FROM ratings WHERE message_id = {answer_id} AND user_id = {user_id}")
        .delete()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
