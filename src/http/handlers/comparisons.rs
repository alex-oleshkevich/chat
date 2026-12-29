use laravel::prelude::*;

use crate::actions::{chats, comparisons};
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct Choice {
    answer_id: i64,
}

pub async fn update(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(choice): Valid<Choice>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;

    comparisons::pick(chat.id, id, choice.answer_id).await?;

    Ok(StatusCode::NO_CONTENT)
}
