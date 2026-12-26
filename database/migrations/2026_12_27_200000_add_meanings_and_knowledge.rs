use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE meanings (
  id INTEGER PRIMARY KEY,
  message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
  file_id INTEGER REFERENCES files(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  model TEXT NOT NULL,
  vector BLOB NOT NULL,
  CHECK ((message_id IS NULL) <> (file_id IS NULL))
) STRICT;
CREATE INDEX meanings_message ON meanings(message_id);
CREATE INDEX meanings_file ON meanings(file_id);

ALTER TABLE messages ADD COLUMN understood INTEGER NOT NULL DEFAULT 0;
ALTER TABLE files ADD COLUMN understood INTEGER NOT NULL DEFAULT 0;
CREATE INDEX messages_not_understood ON messages(id) WHERE understood = 0;
CREATE INDEX files_not_understood ON files(id) WHERE understood = 0;

CREATE TABLE folder_files (
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  PRIMARY KEY (folder_id, file_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX folder_files_file ON folder_files(file_id);
"
    )
    .unprepared()
    .await?;

    Ok(())
}
