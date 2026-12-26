use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE plans (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  inside_nano INTEGER NOT NULL,
  files_bytes INTEGER NOT NULL,
  loops INTEGER NOT NULL,
  paddle_price TEXT
) STRICT;
INSERT INTO plans (name, price_cents, inside_nano, files_bytes, loops) VALUES
  ('Start', 1000, 4000000000, 5000000000, 3),
  ('Plus', 2000, 9000000000, 20000000000, 10),
  ('Pro', 5000, 25000000000, 50000000000, 30),
  ('Max', 10000, 55000000000, 100000000000, 100);

CREATE TABLE subscriptions (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  plan_id INTEGER NOT NULL REFERENCES plans(id),
  source TEXT NOT NULL CHECK (source IN ('paddle','gift')),
  state TEXT NOT NULL CHECK (state IN ('active','past_due','ended')),
  period_start INTEGER NOT NULL,
  period_end INTEGER NOT NULL,
  ends INTEGER NOT NULL DEFAULT 0,
  paddle_id TEXT UNIQUE,
  paddle_customer TEXT,
  occurred_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  plan_id INTEGER REFERENCES plans(id),
  paddle_id TEXT NOT NULL UNIQUE,
  total_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  fee_cents INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX payments_time ON payments(created_at);

CREATE TABLE extras (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  nano INTEGER NOT NULL,
  reason TEXT NOT NULL,
  admin_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX extras_user ON extras(user_id);

CREATE TABLE plan_notes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  what TEXT NOT NULL,
  plan_name TEXT,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX plan_notes_user ON plan_notes(user_id);

CREATE TABLE own_keys (
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  key_cipher TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  problem TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind)
) STRICT, WITHOUT ROWID;
ALTER TABLE users ADD COLUMN own_month_nano INTEGER;
ALTER TABLE users ADD COLUMN plan_warned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN plan_warned_for INTEGER NOT NULL DEFAULT 0;

DROP VIEW spending;
CREATE VIEW spending AS
SELECT workspace_id, user_id, created_at, funding,
  CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END AS nano
FROM usage_calls;
CREATE INDEX usage_calls_person ON usage_calls(user_id, created_at);

DROP VIEW available_models;
ALTER TABLE providers RENAME COLUMN kind TO old_kind;
ALTER TABLE providers ADD COLUMN kind TEXT NOT NULL DEFAULT 'compatible';
UPDATE providers SET kind = old_kind;
ALTER TABLE providers DROP COLUMN old_kind;
CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.created_at,
  m.kind AS purpose, m.sees_images, m.uses_tools, m.unit_nano, m.checked_at, m.problem,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher, 0 AS on_own_key
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;

ALTER TABLE platform ADD COLUMN trial_nano INTEGER NOT NULL DEFAULT 300000000;
ALTER TABLE platform ADD COLUMN trial_files_bytes INTEGER NOT NULL DEFAULT 1000000000;
ALTER TABLE platform ADD COLUMN trial_loops INTEGER NOT NULL DEFAULT 1;
ALTER TABLE platform ADD COLUMN own_keys_open INTEGER NOT NULL DEFAULT 1;
ALTER TABLE platform ADD COLUMN own_files_bytes INTEGER NOT NULL DEFAULT 5000000000;
ALTER TABLE platform ADD COLUMN own_loops INTEGER NOT NULL DEFAULT 10;
ALTER TABLE platform ADD COLUMN model_fee_permille INTEGER NOT NULL DEFAULT 55;
ALTER TABLE platform DROP COLUMN new_workspace_limit_nano;
ALTER TABLE workspaces DROP COLUMN month_limit_nano;
ALTER TABLE members DROP COLUMN month_limit_nano;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
