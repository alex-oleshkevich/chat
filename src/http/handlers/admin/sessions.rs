use laravel::hash::Password;
use laravel::inertia::{self, Inertia, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::actions::admins;
use crate::http::handlers::admin::overview;

#[laravel::input]
#[validate(anyone)]
pub struct Login {
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
    #[validate(required)]
    password: Password,
}

#[laravel::input]
#[validate(anyone)]
pub struct Welcome {
    #[validate(required, password)]
    password: Password,
}

pub async fn create(session: Session) -> laravel::Result<Response> {
    if admins::current(&session).await?.is_some() {
        return Ok(redirect!(overview::index).into_response());
    }

    Ok(inertia::render("Admin/Login", props! {}).into_response())
}

pub async fn store(session: Session, Valid(form): Valid<Login>) -> laravel::Result<Redirect> {
    if !admins::sign_in(&session, &form.email, &form.password).await? {
        invalid!(email => "Wrong email or password.");
    }

    Ok(redirect!(overview::index))
}

pub async fn destroy(session: Session, inertia: Inertia) -> laravel::Result<Redirect> {
    admins::leave(&session)?;
    inertia.clear_history();

    Ok(redirect!(create))
}

pub async fn welcome(Params((id, version)): Params<(i64, i64)>) -> laravel::Result<Page> {
    let admin = admins::invited(id, version).await?;

    Ok(inertia::render("Admin/Welcome", props! { admin }))
}

pub async fn accept(
    session: Session,
    Params((id, version)): Params<(i64, i64)>,
    Valid(form): Valid<Welcome>,
) -> laravel::Result<Redirect> {
    let admin = admins::invited(id, version).await?;
    admins::choose_password(&session, &admin, &form.password).await?;

    Ok(redirect!(overview::index))
}
