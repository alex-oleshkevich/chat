use laravel::auth::{Auth, Passwords};
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::lang;
use laravel::prelude::*;

use crate::http::handlers::chats;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct ForgotPassword {
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
}

#[laravel::input]
#[validate(anyone)]
pub struct ResetPassword {
    #[validate(required)]
    token: String,
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
    #[validate(required, password)]
    password: Password,
}

#[laravel::query]
pub struct ResetLink {
    #[default]
    email: String,
}

pub async fn create() -> Page {
    inertia::render("Auth/ForgotPassword", props! {})
}

pub async fn store(passwords: Passwords<User>, Valid(form): Valid<ForgotPassword>) -> laravel::Result<Redirect> {
    passwords.send_reset_link(&form.email).await?;

    Ok(Redirect::back().with(
        "status",
        lang::get!("If this email has an account, a link is on its way."),
    ))
}

#[laravel::auth::page(reset_password)]
pub async fn edit(
    passwords: Passwords<User>,
    Params(token): Params<String>,
    Query(ResetLink { email }): Query<ResetLink>,
) -> laravel::Result<Page> {
    let valid = passwords.validate(&email, &token).await?.is_some();

    Ok(inertia::render("Auth/ResetPassword", props! { token, email, valid }))
}

pub async fn update(
    auth: Auth<User>,
    passwords: Passwords<User>,
    Valid(form): Valid<ResetPassword>,
) -> laravel::Result<Redirect> {
    let user = passwords.reset(&form.email, &form.token, &form.password).await?;
    auth.login(&user).remember(true).await?;

    Ok(redirect!(chats::create))
}
