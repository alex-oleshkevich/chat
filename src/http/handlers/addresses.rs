use laravel::db;
use laravel::prelude::*;

use crate::actions::letters;
use crate::config::mailbox::Mailbox;
use crate::models::User;

/// Gives a new address. The old one stops working at once.
pub async fn store(user: Authenticated<User>) -> laravel::Result<StatusCode> {
    laravel::abort_unless(Mailbox::current().is_open(), 404)?;
    let (user_id, key) = (user.id, letters::new_key());

    db::query!("UPDATE users SET mail_key = {key} WHERE id = {user_id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(user: Authenticated<User>) -> laravel::Result<StatusCode> {
    let user_id = user.id;

    db::query!("UPDATE users SET mail_key = NULL WHERE id = {user_id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
