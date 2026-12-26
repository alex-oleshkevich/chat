use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE users ADD COLUMN clerk_id TEXT;
CREATE UNIQUE INDEX users_clerk ON users(clerk_id);
ALTER TABLE users DROP COLUMN password;
ALTER TABLE users ADD COLUMN password TEXT;
ALTER TABLE users DROP COLUMN email_verified_at;
UPDATE users SET remember_token = NULL;
DELETE FROM sessions;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
