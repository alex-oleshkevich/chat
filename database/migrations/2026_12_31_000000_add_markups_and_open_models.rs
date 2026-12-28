use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE markups (
  kind TEXT PRIMARY KEY,
  permille INTEGER NOT NULL CHECK (permille >= 1000)
) STRICT, WITHOUT ROWID;
INSERT INTO markups (kind, permille) VALUES
  ('text', 2500), ('image', 3000), ('video', 2000), ('transcription', 3000), ('speech', 3000), ('music', 3000), ('search', 3000);

ALTER TABLE usage_calls ADD COLUMN markup_permille INTEGER NOT NULL DEFAULT 1000;
DROP VIEW spending;
CREATE VIEW spending AS
SELECT workspace_id, user_id, created_at, funding, nano, nano * markup_permille / 1000 AS charged_nano FROM (
  SELECT workspace_id, user_id, created_at, funding, markup_permille,
    CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END AS nano
  FROM usage_calls
);

-- Volumes used to be counted at cost and now are counted in our prices.
UPDATE plans SET inside_nano = CASE WHEN hidden THEN inside_nano * 5 / 2 ELSE price_cents * 10000000 END;
UPDATE extras SET nano = nano * 5 / 2;
UPDATE platform SET trial_nano = 500000000;
ALTER TABLE plans DROP COLUMN model_ids;

ALTER TABLE ai_models ADD COLUMN featured INTEGER NOT NULL DEFAULT 1;
DROP VIEW available_models;
CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.featured, m.created_at,
  m.kind AS purpose, m.sees_images, m.uses_tools, m.unit_nano, m.checked_at, m.problem,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher, 0 AS on_own_key
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
