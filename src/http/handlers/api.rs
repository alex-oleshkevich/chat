use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::notices::Wishes;
use crate::actions::plans;
use crate::http::handlers::{chats, library, loops};
use crate::models::{AiModel, Seat, User};

/// Everything an app needs to draw its first screen.
pub async fn me(user: Authenticated<User>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let standing = plans::standing(user.id).await?;

    Ok(Json(json!({
        "user": { "id": user.id, "name": user.name, "email": user.email, "locale": user.locale, "timezone": user.timezone },
        "workspace": { "id": seat.workspace_id, "name": seat.workspace_name, "role": seat.role },
        "plan": {
            "name": standing.plan.as_ref().map(|plan| &plan.name),
            "percent": standing.percent(),
            "until": standing.until,
        },
        "models": AiModel::for_chat().await?,
    })))
}

pub async fn chats(user: Authenticated<User>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(chats::sidebar(&user, &seat).await?))
}

pub async fn chat(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = crate::actions::chats::find(&user, &seat, &uid).await?;

    Ok(Json(chats::card(&chat, &user).await?))
}

pub async fn library(user: Authenticated<User>, Query(shelf): Query<library::Shelf>) -> laravel::Result<Json<Value>> {
    let (items, has_more) = library::items(&user, &shelf).await?;

    Ok(Json(json!({ "items": items, "has_more": has_more })))
}

pub async fn loops(user: Authenticated<User>) -> laravel::Result<Json<Value>> {
    Ok(Json(json!({ "items": loops::items(&user).await? })))
}

pub async fn wishes(user: Authenticated<User>) -> laravel::Result<Json<Wishes>> {
    Ok(Json(Wishes::of(user.id).await?))
}
