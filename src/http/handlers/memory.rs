use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::memory::{MOST, MOST_INSTRUCTIONS, Memory};
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct MemoryForm {
    #[validate(max_length(20_000))]
    text: Option<String>,
    #[validate(max_length(6_000))]
    instructions: Option<String>,
    /// Of the memory the person has edited.
    updated_at: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Switch {
    on: bool,
}

pub async fn edit(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let user_id = user.id;
    let on = db::query!("SELECT memory_on FROM users WHERE id = {user_id}")
        .scalar::<bool>()
        .await?;

    Ok(inertia::render(
        "Settings/Memory",
        props! {
            memory => Memory::of(&user, &seat).await?,
            on => on.unwrap_or(true),
            most => MOST,
            most_instructions => MOST_INSTRUCTIONS,
        },
    ))
}

pub async fn update(user: Authenticated<User>, Valid(form): Valid<MemoryForm>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let memory = Memory {
        text: form.text.unwrap_or_default(),
        instructions: form.instructions.unwrap_or_default(),
        updated_at: form.updated_at,
    };

    Ok(Json(json!({ "updated_at": memory.save(&user, &seat).await? })))
}

pub async fn turn(user: Authenticated<User>, Valid(form): Valid<Switch>) -> laravel::Result<StatusCode> {
    let (user_id, on) = (user.id, form.on);

    db::query!("UPDATE users SET memory_on = {on} WHERE id = {user_id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
