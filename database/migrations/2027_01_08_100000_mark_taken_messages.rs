use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
-- Written in a chat of another person, which was taken from a shared link.
ALTER TABLE messages ADD COLUMN taken INTEGER NOT NULL DEFAULT 0;
ALTER TABLE files ADD COLUMN taken INTEGER NOT NULL DEFAULT 0;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
