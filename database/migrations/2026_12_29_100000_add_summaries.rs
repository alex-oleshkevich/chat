use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "CREATE TABLE summaries (
           message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
           text TEXT NOT NULL,
           created_at INTEGER NOT NULL
         ) STRICT"
    )
    .unprepared()
    .await?;

    Ok(())
}
