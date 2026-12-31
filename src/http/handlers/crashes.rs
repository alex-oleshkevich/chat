use laravel::prelude::*;

use crate::actions::crashes;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct Crash {
    #[validate(required, max_length(100))]
    page: String,
    #[validate(required, max_length(2000))]
    error: String,
    #[validate(max_length(8000))]
    #[serde(default)]
    stack: String,
}

pub async fn store(_: Authenticated<User>, Valid(crash): Valid<Crash>) -> laravel::Result<StatusCode> {
    crashes::note(&crash.page, &crash.error, &crash.stack).await?;

    Ok(StatusCode::NO_CONTENT)
}
