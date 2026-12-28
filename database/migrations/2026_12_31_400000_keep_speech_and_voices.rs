use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE speeches (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  part INTEGER NOT NULL,
  model_id INTEGER NOT NULL,
  voice TEXT NOT NULL,
  mime TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX speeches_of_message ON speeches (message_id, part, model_id, voice);

CREATE TABLE voice_choices (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  model_id INTEGER NOT NULL REFERENCES ai_models(id) ON DELETE CASCADE,
  voice TEXT NOT NULL,
  PRIMARY KEY (user_id, model_id)
) STRICT, WITHOUT ROWID;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
