use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE subscriptions ADD COLUMN cancel_asked INTEGER NOT NULL DEFAULT 0;

DROP VIEW chat_access;
CREATE VIEW chat_access AS
SELECT c.id AS chat_id, c.user_id, 'owner' AS role FROM chats c
WHERE c.deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM members s WHERE s.workspace_id = c.workspace_id AND s.user_id = c.user_id AND s.disabled_at IS NULL)
UNION ALL
SELECT m.chat_id, m.user_id, m.role FROM chat_members m JOIN chats c ON c.id = m.chat_id WHERE c.deleted_at IS NULL;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
