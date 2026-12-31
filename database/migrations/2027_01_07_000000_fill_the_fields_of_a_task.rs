use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE loops ADD COLUMN skill_id INTEGER REFERENCES skills(id) ON DELETE SET NULL;
ALTER TABLE loops ADD COLUMN filled TEXT NOT NULL DEFAULT '{{}}';
ALTER TABLE loops ADD COLUMN files TEXT NOT NULL DEFAULT '{{}}';
"
    )
    .unprepared()
    .await?;

    Ok(())
}
