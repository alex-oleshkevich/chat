use laravel::prelude::*;
use laravel::task;
use serde_json::{Value, json};

use crate::actions::{chats, forks};
use crate::http::handlers::forks::NewFork;
use crate::models::{Seat, User};

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(form): Valid<NewFork>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    // Paid work runs to its end even when the browser leaves.
    let fork = task::spawn(async move { forks::hand_over(&user, &seat, &chat, id, &form.client_id).await }).await??;

    Ok(Json(json!({ "uid": fork })))
}
