use laravel::http::Streamed;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::takeout;
use crate::models::{Seat, User};

pub async fn index(_user: Authenticated<User>) -> Page {
    inertia::render("Settings/Data", props! {})
}

pub async fn show(user: Authenticated<User>) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let user = user.clone();
    let name = format!("attachment; filename=\"chat-{}.zip\"", laravel::now().date());

    Ok(
        Streamed::channel(async move |sender| takeout::send(&user, &seat, sender).await)
            .content_type("application/zip")
            .into_response()
            .with_headers([
                ("content-disposition", name.as_str()),
                ("x-content-type-options", "nosniff"),
            ]),
    )
}
