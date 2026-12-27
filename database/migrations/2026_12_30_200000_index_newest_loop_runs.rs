use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(tx, "CREATE INDEX loop_runs_newest ON loop_runs(loop_id, id)")
        .unprepared()
        .await?;

    Ok(())
}
