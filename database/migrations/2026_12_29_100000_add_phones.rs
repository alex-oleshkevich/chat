use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "CREATE TABLE phones (
           id INTEGER PRIMARY KEY,
           user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
           token TEXT NOT NULL UNIQUE,
           session_id TEXT NOT NULL,
           created_at INTEGER NOT NULL
         ) STRICT;
         CREATE INDEX phones_user ON phones(user_id);"
    )
    .unprepared()
    .await?;

    Ok(())
}
