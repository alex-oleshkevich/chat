use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
DROP INDEX users_mail_key;
ALTER TABLE users DROP COLUMN mail_key;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
