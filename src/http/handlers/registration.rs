use laravel::auth::{Auth, EmailVerification};
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::accounts;
use crate::http::handlers::chats;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct SignUp {
    #[validate(required, max_length(80))]
    name: String,
    #[transform(lowercase)]
    #[validate(required, email, max_length(254), unique(User::email))]
    email: String,
    #[validate(required, password)]
    password: Password,
}

pub async fn create() -> laravel::Result<Page> {
    Ok(inertia::render(
        "Auth/Register",
        props! { signup_open => accounts::signup_open().await? },
    ))
}

pub async fn store(
    auth: Auth<User>,
    verification: EmailVerification<User>,
    Valid(form): Valid<SignUp>,
) -> laravel::Result<Redirect> {
    laravel::abort_unless(accounts::signup_open().await?, 403)?;

    let user = accounts::register(&form.name, &form.email, &form.password).await?;
    auth.login(&user).remember(true).await?;
    verification.send_link(&user).await?;

    Ok(Redirect::intended(chats::create, ()))
}
