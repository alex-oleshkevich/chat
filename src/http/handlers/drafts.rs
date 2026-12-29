use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::drafts::{self, Draft, Place};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct DraftForm {
    /// Nothing when the person has erased everything.
    #[validate(max_length(400_000))]
    content: Option<String>,
    /// The version these words were written over. Zero when the person began from nothing.
    #[serde(default)]
    version: i64,
}

pub async fn show(user: Authenticated<User>, Params(place): Params<String>) -> laravel::Result<Json<Draft>> {
    let place = Place::find(&user, &place).await?;

    Ok(Json(drafts::read(user.id, place).await?))
}

pub async fn update(
    user: Authenticated<User>,
    Params(place): Params<String>,
    Valid(form): Valid<DraftForm>,
) -> laravel::Result<Json<Draft>> {
    let place = Place::find(&user, &place).await?;

    Ok(Json(
        drafts::write(
            user.id,
            place,
            form.content.as_deref().unwrap_or_default(),
            form.version,
        )
        .await?,
    ))
}

pub async fn question(
    user: Authenticated<User>,
    Params((place, client_id)): Params<(String, String)>,
) -> laravel::Result<Json<Value>> {
    let place = Place::find(&user, &place).await?;

    Ok(Json(
        json!({ "taken": drafts::has_taken(user.id, place, &client_id).await? }),
    ))
}
