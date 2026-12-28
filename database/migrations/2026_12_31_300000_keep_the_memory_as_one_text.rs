use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE memories (
  user_id INTEGER NOT NULL REFERENCES users(id),
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  text TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, workspace_id)
) STRICT, WITHOUT ROWID;
INSERT INTO memories (user_id, workspace_id, text, updated_at)
SELECT user_id, workspace_id, group_concat(text, char(10) ORDER BY updated_at, id), max(updated_at)
FROM facts GROUP BY user_id, workspace_id;
DROP TABLE facts;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
