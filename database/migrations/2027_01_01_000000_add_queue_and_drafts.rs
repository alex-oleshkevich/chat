use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE queued_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  question TEXT NOT NULL CHECK (json_valid(question)),
  held TEXT,
  held_status INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (chat_id, client_id)
) STRICT;
CREATE INDEX queued_questions_user ON queued_questions(user_id);

CREATE TABLE drafts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id INTEGER REFERENCES chats(id) ON DELETE CASCADE,
  folder_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  version INTEGER NOT NULL,
  CHECK (chat_id IS NULL OR folder_id IS NULL)
) STRICT;
CREATE UNIQUE INDEX drafts_place ON drafts(user_id, coalesce(chat_id, 0), coalesce(folder_id, 0));
CREATE INDEX drafts_chat ON drafts(chat_id) WHERE chat_id IS NOT NULL;
CREATE INDEX drafts_folder ON drafts(folder_id) WHERE folder_id IS NOT NULL;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
