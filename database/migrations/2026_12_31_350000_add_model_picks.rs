use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    // Only what a person changed is kept, so a model the operator adds later still comes to everybody.
    db::query!(
        tx,
        "
CREATE TABLE model_picks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  model_id INTEGER NOT NULL REFERENCES ai_models(id) ON DELETE CASCADE,
  shown INTEGER NOT NULL,
  PRIMARY KEY (user_id, model_id)
) STRICT, WITHOUT ROWID;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
