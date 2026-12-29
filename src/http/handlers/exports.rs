use laravel::prelude::*;

use crate::actions::{chats, exports};
use crate::models::{Seat, User};

#[laravel::query]
pub struct Format {
    #[default]
    format: String,
}

async fn render(markdown: String, title: &str, format: &str) -> laravel::Result<Response> {
    let (bytes, ending) = match format {
        "docx" => (exports::docx(markdown).await?, "docx"),
        "pdf" => (exports::pdf(markdown).await?, "pdf"),
        _ => (markdown.into_bytes(), "md"),
    };

    Ok(exports::attachment(bytes, title, ending))
}

pub async fn message(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Query(wanted): Query<Format>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let content = exports::words_of(&chats::message(chat.id, id).await?).await?;

    render(content, &chat.title, &wanted.format).await
}

pub async fn chat(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(wanted): Query<Format>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let markdown = exports::markdown_of(chat.id, &chat.title, chat.head_id).await?;

    render(markdown, &chat.title, &wanted.format).await
}
