use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "UPDATE ai_models SET name = substr(name, instr(name, ': ') + 2) WHERE instr(name, ': ') > 0"
    )
    .unprepared()
    .await?;

    Ok(())
}
