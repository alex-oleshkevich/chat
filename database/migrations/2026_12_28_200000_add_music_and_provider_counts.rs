use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
DROP VIEW available_models;
ALTER TABLE ai_models RENAME COLUMN kind TO old_kind;
ALTER TABLE ai_models ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat';
UPDATE ai_models SET kind = old_kind;
ALTER TABLE ai_models DROP COLUMN old_kind;
CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.created_at,
  m.kind AS purpose, m.sees_images, m.uses_tools, m.unit_nano, m.checked_at, m.problem,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher, 0 AS on_own_key
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;

CREATE TABLE provider_counts (
  provider_id INTEGER NOT NULL REFERENCES providers(id),
  counted_at INTEGER NOT NULL,
  used_nano INTEGER NOT NULL,
  PRIMARY KEY (provider_id, counted_at)
) STRICT, WITHOUT ROWID;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
