use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE folders ADD COLUMN memory TEXT NOT NULL DEFAULT '';
ALTER TABLE folders ADD COLUMN memory_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE folders ADD COLUMN sees_common INTEGER NOT NULL DEFAULT 1;

-- It was in a folder that is gone. Other chats still do not look into it.
ALTER TABLE chats ADD COLUMN apart INTEGER NOT NULL DEFAULT 0;
ALTER TABLE files ADD COLUMN apart INTEGER NOT NULL DEFAULT 0;
ALTER TABLE artifacts ADD COLUMN apart INTEGER NOT NULL DEFAULT 0;

-- What stands behind the border of a folder. Without a number the folder is gone and the border stays.
CREATE VIEW file_borders AS
SELECT file_id, folder_id FROM folder_files
UNION ALL
SELECT f.id, c.folder_id FROM files f JOIN chats c ON c.id = f.chat_id WHERE c.folder_id IS NOT NULL OR c.apart
UNION ALL
SELECT id, NULL FROM files WHERE apart;

CREATE VIEW artifact_borders AS
SELECT a.id AS artifact_id, c.folder_id FROM artifacts a JOIN chats c ON c.id = a.chat_id WHERE c.folder_id IS NOT NULL OR c.apart
UNION ALL
SELECT id, NULL FROM artifacts WHERE apart;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
