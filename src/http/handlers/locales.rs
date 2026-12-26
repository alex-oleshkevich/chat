use laravel::auth::Auth;
use laravel::model::update;
use laravel::prelude::*;

use crate::http::middleware::LOCALES;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct ChooseLocale {
    #[validate(required, max_length(5))]
    locale: String,
}

pub async fn update(auth: Auth<User>, session: Session, Valid(form): Valid<ChooseLocale>) -> laravel::Result<Redirect> {
    laravel::abort_unless(LOCALES.contains(&form.locale.as_str()), 422)?;

    session.put("locale", &form.locale);
    if let Some(mut user) = auth.user().await? {
        update!(user { locale: &form.locale }).await?;
    }

    Ok(Redirect::back())
}
