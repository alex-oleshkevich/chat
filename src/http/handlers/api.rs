use laravel::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::notices::Wishes;
use crate::actions::{comparisons, forks, free, own_keys, plans, voice};
use crate::http::handlers::folders::{self, FolderForm};
use crate::http::handlers::{chats, library, loops};
use crate::models::{AiModel, Job, ModelCard, Seat, User};

#[derive(Serialize)]
struct Priced {
    #[serde(flatten)]
    model: ModelCard,
    /// The part of the plan an ordinary answer takes. None when their own key pays.
    answer_percent: Option<f64>,
}

/// Everything an app needs to draw its first screen.
pub async fn me(user: Authenticated<User>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let standing = plans::standing(user.id).await?;
    let share = comparisons::share(&standing).await?;
    let models: Vec<Priced> = AiModel::for_chat(Some(user.id))
        .await?
        .into_iter()
        .map(|model| Priced {
            answer_percent: share.map(|percent| percent * model.weight),
            model,
        })
        .collect();

    Ok(Json(json!({
        "user": { "id": user.id, "name": user.name, "email": user.email, "locale": user.locale, "timezone": user.timezone },
        "workspace": { "id": seat.workspace_id, "name": seat.workspace_name, "role": seat.role },
        "plan": {
            "name": standing.plan.as_ref().map(|plan| &plan.name),
            "percent": standing.percent(),
            "until": standing.until,
            "own_keys": standing.own_keys,
            "over": standing.is_over(),
            "free": free::offer(user.id).await?,
        },
        "own_keys_open": own_keys::open().await?,
        "models": models,
        "voice": voice::abilities().await?,
        "internet": AiModel::for_job(Job::Search).await.is_ok(),
    })))
}

pub async fn chats(user: Authenticated<User>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(chats::sidebar(&user, &seat).await?))
}

pub async fn chat(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = crate::actions::chats::find(&user, &seat, &uid).await?;

    let mut card = chats::card(&chat, &user).await?;
    card["origin"] = json!(forks::origin(&chat, &user).await?);
    card["forks"] = json!(forks::of_chat(&chat, &user).await?);

    Ok(Json(card))
}

// The website goes to another page after these three, and an app only needs to know that it is done.
pub async fn store_folder(user: Authenticated<User>, Valid(form): Valid<FolderForm>) -> laravel::Result<Json<Value>> {
    Ok(Json(json!({ "id": folders::make(&user, &form).await? })))
}

pub async fn update_folder(
    user: Authenticated<User>,
    id: Params<i64>,
    form: Valid<FolderForm>,
) -> laravel::Result<StatusCode> {
    let _ = folders::update(user, id, form).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy_folder(user: Authenticated<User>, id: Params<i64>) -> laravel::Result<StatusCode> {
    let _ = folders::destroy(user, id).await?;

    Ok(StatusCode::NO_CONTENT)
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
