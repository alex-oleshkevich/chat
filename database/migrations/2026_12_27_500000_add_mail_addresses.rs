use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE users ADD COLUMN mail_key TEXT;
CREATE UNIQUE INDEX users_mail_key ON users(mail_key);
"
    )
    .unprepared()
    .await?;

    Ok(())
}
