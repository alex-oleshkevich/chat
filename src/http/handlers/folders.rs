use laravel::db;
use laravel::prelude::*;

use crate::actions::chats;
use crate::http::handlers;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

#[laravel::input]
#[validate(authenticated)]
pub struct FolderForm {
    #[validate(required, max_length(80))]
    name: String,
    #[validate(max_length(20_000))]
    instructions: Option<String>,
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<FolderForm>) -> laravel::Result<Redirect> {
    let seat = Seat::of(&user).await?;
    let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());
    let (name, instructions) = (&form.name, form.instructions.unwrap_or_default());

    let id = db::query!(
        "INSERT INTO folders (workspace_id, user_id, name, instructions, created_at)
         VALUES ({workspace_id}, {user_id}, {name}, {instructions}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    Ok(Redirect::to(format!(
        "{}?folder={id}",
        route!(handlers::chats::create)?
    )))
}

pub async fn update(
    user: Authenticated<User>,
    Params(id): Params<i64>,
    Valid(form): Valid<FolderForm>,
) -> laravel::Result<Redirect> {
    let seat = Seat::of(&user).await?;
    chats::check_folder(&user, &seat, id).await?;

    let (name, instructions) = (&form.name, form.instructions.unwrap_or_default());
    db::query!("UPDATE folders SET name = {name}, instructions = {instructions} WHERE id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn destroy(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let seat = Seat::of(&user).await?;
    chats::check_folder(&user, &seat, id).await?;

    db::query!("DELETE FROM folders WHERE id = {id}").delete().await?;

    Ok(redirect!(handlers::chats::create))
}
