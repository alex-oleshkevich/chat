use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::{chats, forks};
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct NewFork {
    #[validate(required, min_length(8), max_length(64))]
    pub client_id: String,
}

pub async fn store(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(form): Valid<NewFork>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    let fork = forks::copy(&user, &chat, id, &form.client_id).await?;

    Ok(Json(json!({ "uid": fork })))
}
