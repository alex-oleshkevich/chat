use laravel::http::Streamed;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{free, takeout};
use crate::models::{Seat, User};

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Settings/Data",
        props! { free_agreed => free::agreed(user.id).await? },
    ))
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
