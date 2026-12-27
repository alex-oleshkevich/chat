use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "ALTER TABLE computer_runs ADD COLUMN sprite TEXT;
        ALTER TABLE platform ADD COLUMN sprites_usage_token TEXT;
        ALTER TABLE computer_runs ADD COLUMN pending INTEGER NOT NULL DEFAULT 0;
        UPDATE computer_runs SET sprite=(SELECT computer_name FROM users WHERE users.id=computer_runs.user_id);
        CREATE UNIQUE INDEX computer_pending ON computer_runs(user_id) WHERE pending=1;"
    )
    .unprepared()
    .await?;
    Ok(())
}
