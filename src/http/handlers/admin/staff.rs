use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::admins;
use crate::support::clock::now_ms;

#[derive(Serialize, db::FromRow)]
struct Person {
    id: i64,
    name: String,
    email: String,
    waiting: bool,
    disabled: bool,
    seen_at: Option<i64>,
}

#[laravel::input]
#[validate(anyone)]
pub struct Newcomer {
    #[validate(required, max_length(80))]
    name: String,
    #[transform(lowercase)]
    #[validate(required, email, max_length(254), unique("admins", "email"))]
    email: String,
}

pub async fn index() -> laravel::Result<Page> {
    let staff: Vec<Person> = db::query!(
        "SELECT id, name, email, password IS NULL AS waiting, disabled_at IS NOT NULL AS disabled, seen_at
         FROM admins ORDER BY disabled_at IS NOT NULL, id"
    )
    .select_as()
    .await?;

    Ok(inertia::render("Admin/Staff", props! { staff }))
}

pub async fn store(Valid(form): Valid<Newcomer>) -> laravel::Result<Redirect> {
    inertia::flash("invite_link", admins::invite(&form.email, &form.name).await?)?;

    Ok(Redirect::back())
}

/// A fresh link to choose a password. The old password stops working at once.
pub async fn update(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let row = db::query!("SELECT name, email FROM admins WHERE id = {id}")
        .select_one()
        .await?
        .or_abort(404)?;
    let (name, email): (String, String) = (row.try_get("name")?, row.try_get("email")?);
    inertia::flash("invite_link", admins::invite(&email, &name).await?)?;

    Ok(Redirect::back())
}

pub async fn destroy(session: Session, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let me = admins::current(&session).await?.or_abort(404)?;
    laravel::abort_if(me.id == id, 422)?;
    let now = now_ms();

    db::query!("UPDATE admins SET disabled_at = {now}, password = NULL, version = version + 1 WHERE id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}
