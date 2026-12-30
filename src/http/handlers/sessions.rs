use laravel::auth::Auth;
use laravel::inertia::{self, Inertia, Page, props};
use laravel::lang;
use laravel::prelude::*;
use laravel::session::Session;

use crate::actions::{accounts, identity};
use crate::config::clerk::Clerk;
use crate::http::handlers::app_pages::APP_SESSION;
use crate::http::handlers::chats;
use crate::models::User;

const CLERK_SESSION: &str = "clerk_session";

#[laravel::input]
#[validate(anyone)]
pub struct Entry {
    #[validate(required, max_length(8192))]
    token: String,
}

async fn page(joining: bool) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Auth/Enter",
        props! { joining, clerk_key => Clerk::current().publishable_key, signup_open => accounts::signup_open().await? },
    ))
}

#[laravel::auth::page(login)]
pub async fn create() -> laravel::Result<Page> {
    page(false).await
}

pub async fn join() -> laravel::Result<Page> {
    page(true).await
}

pub async fn store(auth: Auth<User>, session: Session, Valid(form): Valid<Entry>) -> laravel::Result<Redirect> {
    let refuse = async |sid: Option<&str>, words: String| {
        if let Some(sid) = sid {
            identity::end_session(sid).await;
        }

        Ok(redirect!(create).with("status", words))
    };

    let Some(claims) = identity::verify(&form.token).await? else {
        return refuse(
            None,
            lang::get!("This sign-in did not work. Please try again.").to_string(),
        )
        .await;
    };
    let Some(profile) = identity::profile(&claims.sub).await? else {
        return refuse(Some(&claims.sid), lang::get!("Confirm your email first.").to_string()).await;
    };
    let Some(user) = accounts::of(&profile).await? else {
        let words = lang::get!("New accounts are closed for now. Please come back later.");

        return refuse(Some(&claims.sid), words.to_string()).await;
    };
    if user.blocked_at.is_some() {
        let words = lang::get!("This account is blocked. Write to support.");

        return refuse(Some(&claims.sid), words.to_string()).await;
    }

    auth.login(&user).await?;
    session.put(CLERK_SESSION, &claims.sid);

    Ok(Redirect::intended(chats::create, ()))
}

pub async fn destroy(auth: Auth<User>, session: Session, inertia: Inertia) -> laravel::Result<Redirect> {
    let sid = session.get::<String>(CLERK_SESSION);
    let in_app = session.get::<String>(APP_SESSION).is_some();
    auth.logout_current_device().await?;
    inertia.clear_history();
    if let Some(sid) = sid {
        identity::end_session(&sid).await;
    }
    if in_app {
        // The app signs itself out when it sees this.
        return Ok(Redirect::to("/login?left=1"));
    }

    Ok(redirect!(create))
}
