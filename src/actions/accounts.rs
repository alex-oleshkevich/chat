use laravel::hash::Password;
use laravel::model::{create, update};
use laravel::{db, lang};

use crate::models::User;
use crate::support::clock::now_ms;

pub async fn signup_open() -> laravel::Result<bool> {
    Ok(db::query!("SELECT signup_open FROM platform")
        .scalar::<bool>()
        .await?
        .unwrap_or(false))
}

pub async fn register(name: &str, email: &str, password: &Password) -> laravel::Result<User> {
    let verified = !laravel::config()
        .section::<crate::config::platform::Platform>()
        .require_verified_email;

    db::transaction(async |_| {
        let mut user = create!(User {
            name,
            email,
            password,
            locale: lang::locale(),
            email_verified_at: verified.then(|| laravel::now().timestamp()),
        })
        .await?;

        let (user_id, now) = (user.id, now_ms());
        let workspace_id = db::query!(
            "INSERT INTO workspaces (name, month_limit_nano, created_at)
             SELECT {name}, new_workspace_limit_nano, {now} FROM platform RETURNING id"
        )
        .insert_returning_id()
        .await?;

        db::query!(
            "INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ({workspace_id}, {user_id}, 'owner', {now})"
        )
        .insert()
        .await?;

        update!(user { workspace_id }).await?;

        Ok(user)
    })
    .await
}
