use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "CREATE TABLE offers (
           url TEXT PRIMARY KEY,
           is_on INTEGER NOT NULL,
           countries TEXT NOT NULL
         ) STRICT, WITHOUT ROWID"
    )
    .unprepared()
    .await?;

    Ok(())
}
