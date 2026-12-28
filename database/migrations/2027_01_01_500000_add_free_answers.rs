use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE platform ADD COLUMN free_answers INTEGER NOT NULL DEFAULT 10;
ALTER TABLE users ADD COLUMN free_agreed_at INTEGER;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
