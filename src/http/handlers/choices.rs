use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{choices, plans};
use crate::models::{AiModel, Job, User};

#[laravel::input]
#[validate(authenticated)]
pub struct ChoiceForm {
    model_id: Option<i64>,
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Settings/Models",
        props! {
            models => AiModel::for_chat(Some(user.id)).await?,
            choices => choices::all(&user).await?,
            trial => plans::standing(user.id).await?.plan.is_none(),
        },
    ))
}

pub async fn update(
    user: Authenticated<User>,
    Params(role): Params<Job>,
    Valid(form): Valid<ChoiceForm>,
) -> laravel::Result<StatusCode> {
    choices::choose(user.id, role, form.model_id).await?;

    Ok(StatusCode::NO_CONTENT)
}
