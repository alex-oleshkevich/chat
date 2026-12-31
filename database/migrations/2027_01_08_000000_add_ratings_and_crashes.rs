use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE ratings (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  good INTEGER NOT NULL CHECK (good IN (0, 1)),
  reason TEXT CHECK (reason IN ('wrong', 'missed', 'long')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX ratings_created ON ratings(created_at);

CREATE TABLE crashes (
  id INTEGER PRIMARY KEY,
  page TEXT NOT NULL,
  error TEXT NOT NULL,
  place TEXT NOT NULL,
  times INTEGER NOT NULL DEFAULT 1,
  last_at INTEGER NOT NULL,
  UNIQUE (page, error, place)
) STRICT;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
