use laravel::auth::{Auth, EmailVerification};
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::lang;
use laravel::model::update;
use laravel::prelude::*;

use crate::config::platform::Platform;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct Profile {
    #[validate(required, max_length(80))]
    name: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewEmail {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254), unique(User::email))]
    email: String,
    #[validate(required, current_password)]
    email_password: Password,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewPassword {
    #[validate(required, current_password)]
    current_password: Password,
    #[validate(required, password)]
    password: Password,
}

pub async fn edit(_: Authenticated<User>) -> Page {
    inertia::render("Settings/Profile", props! {})
}

pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    Valid(form): Valid<Profile>,
) -> laravel::Result<Redirect> {
    update!(user { name: &form.name }).await?;
    inertia::flash("toast", lang::get!("Saved."))?;

    Ok(Redirect::back())
}

pub async fn update_email(
    Authenticated(mut user): Authenticated<User>,
    verification: EmailVerification<User>,
    Valid(form): Valid<NewEmail>,
) -> laravel::Result<Redirect> {
    let must_verify = laravel::config().section::<Platform>().require_verified_email;
    let verified_at = (!must_verify).then(|| laravel::now().timestamp());

    update!(user {
        email: &form.email,
        email_verified_at: verified_at
    })
    .await?;
    verification.send_link(&user).await?;
    inertia::flash("toast", lang::get!("Saved."))?;

    Ok(Redirect::back())
}

pub async fn update_password(auth: Auth<User>, Valid(form): Valid<NewPassword>) -> laravel::Result<Redirect> {
    auth.update_password(&form.password).await?;
    inertia::flash("toast", lang::get!("Password changed. Other devices are signed out."))?;

    Ok(Redirect::back())
}
