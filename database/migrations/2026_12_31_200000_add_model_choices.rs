use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE model_choices (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  model_id INTEGER NOT NULL REFERENCES ai_models(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role)
) STRICT, WITHOUT ROWID;

ALTER TABLE ai_models ADD COLUMN lengths TEXT;
DROP VIEW available_models;
CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.featured, m.created_at,
  m.kind AS purpose, m.sees_images, m.uses_tools, m.unit_nano, m.lengths, m.checked_at, m.problem,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher, 0 AS on_own_key
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
