use laravel::auth::{EmailVerification, InvalidVerificationLink, MustVerifyEmail};
use laravel::inertia;
use laravel::lang;
use laravel::prelude::*;
use laravel::url::InvalidSignature;

use crate::http::handlers::chats;
use crate::models::User;

pub async fn store(user: Authenticated<User>, verification: EmailVerification<User>) -> laravel::Result<Redirect> {
    if !user.has_verified_email() {
        verification.send_link(&user).await?;
        inertia::flash("toast", lang::get!("A new link is on its way."))?;
    }

    Ok(Redirect::back())
}

#[laravel::auth::page(verify_email)]
pub async fn show(verification: EmailVerification<User>) -> laravel::Result<Redirect> {
    let message = match verification.verify().await {
        Ok(_) => lang::get!("Your email is confirmed."),
        Err(error) if error.is::<InvalidSignature>() || error.is::<InvalidVerificationLink>() => {
            lang::get!("This link has expired. Ask for a new one.")
        }
        Err(error) => return Err(error),
    };
    inertia::flash("toast", message)?;

    Ok(redirect!(chats::create))
}
