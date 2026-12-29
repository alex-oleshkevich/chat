use laravel::auth::RequestGuard;
use laravel::container::singleton;
use laravel::lang;
use laravel::prelude::*;

use crate::actions::{accounts, identity};
use crate::http::middleware::LOCALES;
use crate::models::User;

/// Lets in an app that shows the token of its Clerk session.
#[singleton]
pub struct ClerkTokens;

impl RequestGuard for ClerkTokens {
    type User = User;

    async fn user(&self, request: &mut Request) -> laravel::Result<Option<User>> {
        let refused = || Err(laravel::abort(401).with_header("WWW-Authenticate", "Bearer"));
        let Some(token) = request.bearer_token().map(str::to_owned) else {
            return refused();
        };
        let Some(claims) = identity::verify_app(&token).await? else {
            return refused();
        };
        // A new account keeps this language.
        lang::set_locale(request.preferred_locale());
        let known = match User::first_where(User::clerk_id.eq(&claims.sub)).await? {
            Some(user) => Some(user),
            None => match identity::profile(&claims.sub).await? {
                Some(profile) => accounts::of(&profile).await?,
                None => None,
            },
        };
        let Some(user) = known.filter(|user| user.blocked_at.is_none()) else {
            return refused();
        };
        if let Some(locale) = LOCALES.into_iter().find(|locale| *locale == user.locale) {
            lang::set_locale(locale);
        }
        request.extensions_mut().insert(claims);

        Ok(Some(user))
    }
}
