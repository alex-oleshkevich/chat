use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE chats ADD COLUMN forked_from INTEGER REFERENCES messages(id) ON DELETE SET NULL;
ALTER TABLE chats ADD COLUMN copied_until INTEGER;
ALTER TABLE chats ADD COLUMN brief TEXT;
-- Strangers wrote in the old chat, whose words this one goes on with.
ALTER TABLE chats ADD COLUMN heard_strangers INTEGER NOT NULL DEFAULT 0;
CREATE INDEX chats_forked_from ON chats(forked_from) WHERE forked_from IS NOT NULL;

ALTER TABLE messages ADD COLUMN copied_from INTEGER REFERENCES messages(id) ON DELETE SET NULL;
-- The original of this copy came with a skill or from a task. The copy says so itself, as the original may be gone one day.
ALTER TABLE messages ADD COLUMN from_skill INTEGER NOT NULL DEFAULT 0;
CREATE INDEX messages_copied_from ON messages(copied_from) WHERE copied_from IS NOT NULL;
DROP INDEX messages_not_understood;
CREATE INDEX messages_not_understood ON messages(id) WHERE understood = 0 AND copied_from IS NULL;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
