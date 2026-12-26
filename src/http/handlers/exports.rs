use laravel::prelude::*;
use laravel::{db, lang};

use crate::actions::{chats, exports};
use crate::models::{Seat, User};

#[laravel::query]
pub struct Format {
    #[default]
    format: String,
}

async fn render(markdown: String, title: &str, format: &str) -> laravel::Result<Response> {
    let (bytes, ending) = match format {
        "docx" => (exports::docx(&markdown)?, "docx"),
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
    let content = chats::message(chat.id, id).await?.content;

    render(content, &chat.title, &wanted.format).await
}

pub async fn chat(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(wanted): Query<Format>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let head_id = chat.head_id;

    let mut markdown = format!("# {}\n", chat.title);
    for row in db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM messages WHERE id = {head_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id
         )
         SELECT m.role, m.content, coalesce(m.model_name, '') AS model_name FROM path p JOIN messages m ON m.id = p.id
         ORDER BY p.depth DESC"
    )
    .select()
    .await?
    .iter()
    {
        let (role, content, model): (String, String, String) = (
            row.try_get("role")?,
            row.try_get("content")?,
            row.try_get("model_name")?,
        );
        let who = if role == "user" {
            lang::get!("Question").to_string()
        } else {
            model
        };
        markdown.push_str(&format!("\n### {who}\n\n{content}\n"));
    }

    render(markdown, &chat.title, &wanted.format).await
}
