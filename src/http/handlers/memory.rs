use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::facts;
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct FactForm {
    #[validate(required, max_length(300))]
    text: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Switch {
    on: bool,
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let user_id = user.id;
    let on = db::query!("SELECT memory_on FROM users WHERE id = {user_id}")
        .scalar::<bool>()
        .await?;

    Ok(inertia::render(
        "Settings/Memory",
        props! { facts => facts::all(&user, &seat).await?, on => on.unwrap_or(true) },
    ))
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<FactForm>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    facts::add(&user, &seat, &form.text, None).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn update(
    user: Authenticated<User>,
    Params(id): Params<i64>,
    Valid(form): Valid<FactForm>,
) -> laravel::Result<StatusCode> {
    facts::change(&user, id, &form.text).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<StatusCode> {
    facts::forget(&user, id).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn turn(user: Authenticated<User>, Valid(form): Valid<Switch>) -> laravel::Result<StatusCode> {
    let (user_id, on) = (user.id, form.on);

    db::query!("UPDATE users SET memory_on = {on} WHERE id = {user_id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
