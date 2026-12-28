use laravel::prelude::*;

use crate::actions::chats;
use crate::actions::queue::{self, Line};
use crate::http::handlers::messages::NewMessage;
use crate::models::{AiModel, Seat, User};

#[laravel::query]
pub struct Adding {
    /// The question waits until the person lets the line go on.
    #[default]
    paused: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Resumed {
    model_id: Option<i64>,
    web: Option<bool>,
    /// The person knows that a free model answers because their plan is used up.
    #[serde(default)]
    free: bool,
}

pub async fn index(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Line>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;

    Ok(Json(queue::line(chat.id, &user, &seat).await?))
}

pub async fn store(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(adding): Query<Adding>,
    Valid(form): Valid<NewMessage>,
) -> laravel::Result<Json<Line>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;

    queue::add(&user, &seat, &chat, form.waiting(&user, &seat).await?, adding.paused).await?;
    queue::go_on(chat.id, None).await?;

    Ok(Json(queue::line(chat.id, &user, &seat).await?))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<Resumed>,
) -> laravel::Result<Json<Line>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;
    if form.model_id.is_some() {
        AiModel::pick(form.model_id).await?;
    }

    queue::resume(chat.id, user.id, form.model_id, form.web, form.free).await?;

    Ok(Json(queue::line(chat.id, &user, &seat).await?))
}

pub async fn destroy(
    user: Authenticated<User>,
    Params((uid, client_id)): Params<(String, String)>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;

    laravel::abort_unless(queue::remove(chat.id, user.id, &client_id).await?, 404)?;

    Ok(StatusCode::NO_CONTENT)
}
