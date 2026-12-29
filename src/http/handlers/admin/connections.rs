use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::offers;

#[laravel::input]
#[validate(anyone)]
pub struct Choice {
    #[validate(required, max_length(1000))]
    url: String,
    on: bool,
    countries: Vec<String>,
}

pub async fn index() -> laravel::Result<Page> {
    Ok(inertia::render(
        "Admin/Connections",
        props! { offers => offers::all().await?, countries => offers::countries() },
    ))
}

pub async fn update(Valid(choice): Valid<Choice>) -> laravel::Result<StatusCode> {
    offers::choose(&choice.url, choice.on, &choice.countries).await?;

    Ok(StatusCode::NO_CONTENT)
}
