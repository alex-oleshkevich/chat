mod handle_inertia_requests;

use laravel::auth::Auth;
use laravel::http::{Next, middleware};
use laravel::lang;
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;

use crate::actions::admins;
use crate::actions::payments::Gateway;
use crate::config::clerk::Clerk;
use crate::models::User;

pub const LOCALES: [&str; 4] = ["en", "ru", "uk", "pl"];

#[middleware]
pub async fn localize(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    let chosen = match auth.user().await? {
        Some(user) => Some(user.locale),
        None => request.session()?.get::<String>("locale"),
    };
    match LOCALES.into_iter().find(|known| chosen.as_deref() == Some(*known)) {
        Some(locale) => lang::set_locale(locale),
        None => lang::set_locale(request.preferred_locale()),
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

fn site_policy() -> String {
    let clerk = Clerk::current().frontend().unwrap_or_default();
    // bePaid opens a page of its own and needs nothing here.
    let (styles, scripts, frames) = match Gateway::current() {
        Gateway::Paddle => (
            "https://cdn.paddle.com https://sandbox-cdn.paddle.com",
            "https://cdn.paddle.com",
            "https://buy.paddle.com https://sandbox-buy.paddle.com",
        ),
        Gateway::Bepaid => ("", "", ""),
    };

    format!(
        "default-src 'self'; img-src 'self' data: blob: https://img.clerk.com; media-src 'self' data: blob:; \
         style-src 'self' 'unsafe-inline' {styles}; \
         script-src 'self' {clerk} https://challenges.cloudflare.com https://*.protect.clerk.com {scripts}; \
         connect-src 'self' {clerk} https://*.protect.clerk.com:*; \
         frame-src 'self' https://challenges.cloudflare.com https://*.protect.clerk.com {frames} \
         https://www.youtube-nocookie.com; \
         worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
    )
}

#[middleware]
pub async fn content_policy(request: Request, next: Next) -> laravel::Result<Response> {
    let font = request.uri().path().starts_with("/fonts/");
    let mut response = next.run(request).await;
    if font && response.status().is_success() {
        // Pages made in a chat have no address of their own, and a browser gives fonts to them only with this permission.
        response = response.with_headers([
            ("access-control-allow-origin", "*"),
            ("cache-control", "public, max-age=2592000"),
        ]);
    }
    if response.headers().contains_key("content-security-policy") {
        return Ok(response);
    }

    Ok(response.with_header("content-security-policy", site_policy()))
}

#[middleware]
pub async fn admins_only(request: Request, next: Next) -> laravel::Result<Response> {
    if admins::current(request.session()?).await?.is_none() {
        return Ok(Redirect::to("/admin/login").into_response());
    }

    Ok(next.run(request).await)
}
