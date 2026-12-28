use laravel::prelude::*;

use crate::actions::choices;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct PickForm {
    shown: bool,
}

pub async fn update(
    user: Authenticated<User>,
    Params(id): Params<i64>,
    Valid(form): Valid<PickForm>,
) -> laravel::Result<StatusCode> {
    choices::show(user.id, id, form.shown).await?;

    Ok(StatusCode::NO_CONTENT)
}
