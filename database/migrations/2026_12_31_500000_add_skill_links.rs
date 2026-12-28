use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
-- Where a copy came from. Its words were written by another person, and stay so whatever happens to the original.
ALTER TABLE skills ADD COLUMN taken_from TEXT;
ALTER TABLE skills ADD COLUMN taken_number INTEGER;
CREATE UNIQUE INDEX skills_taken ON skills(user_id, workspace_id, taken_from, taken_number)
  WHERE taken_from IS NOT NULL AND deleted_at IS NULL;

-- The chat has followed such a copy. Kept here, because a deleted skill is wiped in a month and its words stay in the chat.
ALTER TABLE chats ADD COLUMN strange INTEGER NOT NULL DEFAULT 0;

CREATE TABLE skill_links (
  skill_id INTEGER PRIMARY KEY REFERENCES skills(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  for_all INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE skill_people (
  id INTEGER PRIMARY KEY,
  skill_id INTEGER NOT NULL REFERENCES skill_links(skill_id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (skill_id, email)
) STRICT;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
