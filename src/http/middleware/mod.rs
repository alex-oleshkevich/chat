mod handle_inertia_requests;

use laravel::auth::Auth;
use laravel::http::{Next, middleware};
use laravel::lang;
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;

use crate::models::User;

pub const LOCALES: [&str; 4] = ["en", "ru", "uk", "pl"];

#[middleware]
pub async fn localize(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    let chosen = match auth.user().await? {
        Some(user) => Some(user.locale),
        None => request.session()?.get::<String>("locale"),
    };
    if let Some(locale) = LOCALES.into_iter().find(|known| chosen.as_deref() == Some(*known)) {
        lang::set_locale(locale);
    }

    Ok(next.run(request).await)
}

#[middleware]
pub async fn refuse_blocked(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    if auth.user().await?.is_some_and(|user| user.blocked_at.is_some()) {
        auth.logout().await?;

        return Ok(Redirect::to("/login")
            .with("status", lang::get!("This account is blocked. Write to support."))
            .into_response());
    }

    Ok(next.run(request).await)
}

const CONTENT_POLICY: &str = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; \
     worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

#[middleware]
pub async fn content_policy(request: Request, next: Next) -> laravel::Result<Response> {
    let response = next.run(request).await;
    if response.headers().contains_key("content-security-policy") {
        return Ok(response);
    }

    Ok(response.with_header("content-security-policy", CONTENT_POLICY))
}

// Everyone else gets 404: the operator area must not reveal that it exists.
#[middleware]
pub async fn operator_only(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    laravel::abort_unless(
        auth.user()
            .await?
            .is_some_and(|user| user.is_operator && user.blocked_at.is_none()),
        404,
    )?;

    Ok(next.run(request).await)
}
