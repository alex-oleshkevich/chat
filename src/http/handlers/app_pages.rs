use laravel::auth::Auth;
use laravel::prelude::*;
use laravel::session::Session;
use url::Url;

use crate::actions::identity::Claims;
use crate::models::User;

/// Other than the session of the site: signing out on a page must not end the session of the app behind its back.
pub const APP_SESSION: &str = "app_session";

#[laravel::query]
pub struct Wanted {
    to: String,
}

/// Brings a person of the app to a page of the site, signed in there as well.
pub async fn show(
    auth: Auth<User>,
    session: Session,
    Query(wanted): Query<Wanted>,
    request: Request,
) -> laravel::Result<Redirect> {
    let user = auth.user().await?.or_abort(401)?;
    let claims = request.extension::<Claims>().or_abort(401)?;
    let site = Url::parse(&laravel::config().app.url)?;
    let page = site.join(&wanted.to).ok().filter(|page| page.origin() == site.origin());

    // Nothing of whoever had this browser before comes along.
    session.invalidate()?;
    auth.login(&user).await?;
    session.put(APP_SESSION, &claims.sid);

    Ok(Redirect::to(page.unwrap_or(site).to_string()))
}
