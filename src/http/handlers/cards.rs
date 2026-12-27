use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{cards, web};
use crate::models::User;

const MOST_PICTURE_BYTES: usize = 1024 * 1024;

pub async fn index(_user: Authenticated<User>) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Cards",
        props! { live => inertia::defer(cards::live_samples) },
    ))
}

/// The cover of a video. It goes through us, so YouTube hears about a reader only when they press play.
pub async fn video_picture(Params(id): Params<String>) -> laravel::Result<Response> {
    laravel::abort_unless(cards::is_video_id(&id), 404)?;
    let picture = web::fetch(
        &format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"),
        MOST_PICTURE_BYTES,
    )
    .await?;
    laravel::abort_unless(picture.mime.starts_with("image/jpeg"), 404)?;

    Ok(picture.bytes.into_response().with_headers([
        ("content-type", "image/jpeg"),
        ("x-content-type-options", "nosniff"),
        ("cache-control", "public, max-age=604800"),
    ]))
}
