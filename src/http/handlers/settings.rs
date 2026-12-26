use laravel::inertia::{self, Page, props};
use laravel::lang;
use laravel::model::update;
use laravel::prelude::*;

use crate::config::clerk::Clerk;
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct Profile {
    #[validate(required, max_length(80))]
    name: String,
}

pub async fn edit(_: Authenticated<User>) -> Page {
    inertia::render("Settings/Profile", props! {})
}

pub async fn access(_: Authenticated<User>) -> Page {
    inertia::render(
        "Settings/Access",
        props! { clerk_key => Clerk::current().publishable_key },
    )
}

pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    Valid(form): Valid<Profile>,
) -> laravel::Result<Redirect> {
    update!(user { name: &form.name }).await?;
    inertia::flash("toast", lang::get!("Saved."))?;

    Ok(Redirect::back())
}
