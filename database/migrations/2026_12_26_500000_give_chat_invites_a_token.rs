use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
DELETE FROM chat_invites;
ALTER TABLE chat_invites ADD COLUMN token TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX chat_invites_token ON chat_invites(token);
"
    )
    .unprepared()
    .await?;

    Ok(())
}
