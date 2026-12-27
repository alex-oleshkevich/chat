use laravel::model::update;
use laravel::prelude::*;

use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct ChooseTimezone {
    #[validate(required, max_length(64))]
    timezone: String,
}

pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    Valid(form): Valid<ChooseTimezone>,
) -> laravel::Result<StatusCode> {
    laravel::now().in_tz(&form.timezone).ok().or_abort(422)?;
    update!(user {
        timezone: Some(form.timezone)
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
