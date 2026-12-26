use laravel::db;
use laravel::model::update;
use laravel::prelude::*;

use crate::http::handlers::chats;
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct WorkspaceForm {
    #[validate(required, max_length(80))]
    name: String,
}

pub async fn update(user: Authenticated<User>, Valid(form): Valid<WorkspaceForm>) -> laravel::Result<Redirect> {
    let seat = Seat::manager(&user).await?;
    let (workspace_id, name) = (seat.workspace_id, &form.name);

    db::query!("UPDATE workspaces SET name = {name} WHERE id = {workspace_id}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn open(Authenticated(mut user): Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let user_id = user.id;
    db::query!("SELECT 1 FROM members WHERE workspace_id = {id} AND user_id = {user_id} AND disabled_at IS NULL")
        .scalar::<i64>()
        .await?
        .or_abort(404)?;

    update!(user { workspace_id: id }).await?;

    Ok(redirect!(chats::create))
}
