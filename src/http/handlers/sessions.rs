use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Inertia, Page, props};
use laravel::prelude::*;
use laravel::rate_limit::Limit;

use crate::actions::accounts;
use crate::http::handlers::chats;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct Login {
    #[transform(lowercase)]
    #[validate(required, email)]
    email: String,
    #[validate(required)]
    password: Password,
}

#[laravel::auth::page(login)]
pub async fn create() -> laravel::Result<Page> {
    Ok(inertia::render(
        "Auth/Login",
        props! { signup_open => accounts::signup_open().await? },
    ))
}

pub async fn store(auth: Auth<User>, form: Valid<Login>) -> laravel::Result<Redirect> {
    auth.attempt(&form.email, &form.password)
        .remember(true)
        .throttle(Limit::per_minute(5))
        .await?;

    Ok(Redirect::intended(chats::create, ()))
}

pub async fn destroy(auth: Auth<User>, inertia: Inertia) -> laravel::Result<Redirect> {
    auth.logout_current_device().await?;
    inertia.clear_history();

    Ok(redirect!(create))
}
