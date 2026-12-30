use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE model_trials (
  id INTEGER PRIMARY KEY,
  provider_kind TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  model_name TEXT NOT NULL,
  cost_nano INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX model_trials_created ON model_trials(created_at);

CREATE VIEW all_calls AS
SELECT id, workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_name, status, outcome,
  cost_nano, cost_source, created_at, finished_at
FROM usage_calls
UNION ALL
SELECT -id, NULL, NULL, 'trial', 'house', 'trial', provider_kind, provider_name, model_name, 'settled', 'ok',
  cost_nano, 'provider', created_at, created_at
FROM model_trials;

CREATE VIEW all_spending AS
SELECT id, user_id, created_at, funding, kind, paid_nano FROM spending
UNION ALL
SELECT -id, NULL, created_at, 'house', 'trial', cost_nano * (1000 + (SELECT model_fee_permille FROM platform)) / 1000
FROM model_trials;

-- New chats begin with the model of the role: it was the other of two settings that said different things.
UPDATE ai_models SET is_default = 0 WHERE is_default = 1 AND EXISTS (
  SELECT 1 FROM model_roles r JOIN available_models m ON m.id = r.model_id WHERE r.role = 'chat' AND m.featured
);
UPDATE ai_models SET is_default = 1 WHERE id = (SELECT model_id FROM model_roles WHERE role = 'chat')
  AND featured AND deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM ai_models WHERE is_default = 1 AND deleted_at IS NULL);
"
    )
    .unprepared()
    .await?;

    Ok(())
}
