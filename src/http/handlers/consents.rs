use laravel::prelude::*;

use crate::actions::free;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct Consent {
    free: bool,
}

pub async fn update(user: Authenticated<User>, Valid(form): Valid<Consent>) -> laravel::Result<StatusCode> {
    free::agree(user.id, form.free).await?;

    Ok(StatusCode::NO_CONTENT)
}
