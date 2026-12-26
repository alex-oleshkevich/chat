use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE brands (
  workspace_id INTEGER PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  main TEXT NOT NULL,
  accent TEXT NOT NULL,
  words TEXT NOT NULL,
  background TEXT NOT NULL,
  font TEXT NOT NULL,
  voice TEXT NOT NULL,
  logo TEXT NOT NULL
) STRICT;

CREATE TABLE artifact_comments (
  id INTEGER PRIMARY KEY,
  artifact_id INTEGER NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX artifact_comments_artifact ON artifact_comments(artifact_id);
"
    )
    .unprepared()
    .await?;

    Ok(())
}
