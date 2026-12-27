use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(tx, "ALTER TABLE plans ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE plans ADD COLUMN model_ids TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE plans ADD COLUMN computer_hours INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE platform ADD COLUMN sprites_token TEXT;
    ALTER TABLE platform ADD COLUMN computers_enabled INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN computer_name TEXT;
    ALTER TABLE users ADD COLUMN computer_closed INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE computer_runs (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        started_at INTEGER NOT NULL,
        seconds INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX computer_usage ON computer_runs(user_id, started_at);")
    .unprepared().await?;
    Ok(())
}
