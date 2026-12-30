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
  hold_nano INTEGER NOT NULL,
  cost_nano INTEGER,
  cost_source TEXT,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX model_trials_created ON model_trials(created_at);

CREATE VIEW all_calls AS
SELECT id, workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_name, status, outcome,
  cost_nano, cost_source, created_at, finished_at
FROM usage_calls
UNION ALL
SELECT -id, NULL, NULL, 'trial', 'house', 'trial', provider_kind, provider_name, model_name,
  CASE WHEN cost_nano IS NULL THEN 'sent' ELSE 'settled' END, CASE WHEN cost_nano IS NOT NULL THEN 'ok' END,
  cost_nano, cost_source, created_at, created_at
FROM model_trials;

CREATE VIEW all_spending AS
SELECT id, user_id, created_at, funding, kind, paid_nano FROM spending
UNION ALL
SELECT -id, NULL, created_at, 'house', 'trial',
  coalesce(cost_nano, hold_nano) * (1000 + (SELECT model_fee_permille FROM platform)) / 1000
FROM model_trials;

-- A removed provider used to leave its models in the roles.
UPDATE model_roles SET model_id = (SELECT id FROM available_models WHERE id = model_roles.model_id),
  spare_id = (SELECT id FROM available_models WHERE id = model_roles.spare_id);

-- New chats begin with the model of the role: it was the other of two settings that said different things.
CREATE TEMP TABLE first_model AS
SELECT m.id FROM model_roles r JOIN available_models m ON m.id = r.model_id
WHERE r.role = 'chat' AND m.featured
  AND NOT EXISTS (SELECT 1 FROM model_roles f WHERE f.role = 'free' AND m.id IN (f.model_id, f.spare_id));
UPDATE ai_models SET is_default = 0 WHERE is_default = 1 AND EXISTS (SELECT 1 FROM first_model);
UPDATE ai_models SET is_default = 1 WHERE id IN (SELECT id FROM first_model);
DROP TABLE first_model;
UPDATE model_roles SET model_id = NULL WHERE role = 'chat';
UPDATE model_roles SET spare_id = NULL WHERE role = 'chat'
  AND EXISTS (SELECT 1 FROM model_roles f WHERE f.role = 'free' AND model_roles.spare_id IN (f.model_id, f.spare_id));
"
    )
    .unprepared()
    .await?;

    Ok(())
}
