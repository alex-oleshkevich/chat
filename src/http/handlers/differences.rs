use laravel::prelude::*;
use laravel::task;

use crate::actions::chats;
use crate::actions::comparisons::{self, Differences};
use crate::models::{Seat, User};

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
) -> laravel::Result<Json<Differences>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;
    let seat = chats::payer(&user, &chat).await?;
    // Paid work runs to its end even when the browser leaves.
    let found = task::spawn(async move { comparisons::differences(&user, &seat, chat.id, id).await }).await??;

    Ok(Json(found))
}
