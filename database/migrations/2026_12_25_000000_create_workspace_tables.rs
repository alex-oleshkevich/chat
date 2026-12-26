use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE platform (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  signup_open INTEGER NOT NULL,
  new_workspace_limit_nano INTEGER NOT NULL,
  day_limit_nano INTEGER NOT NULL
) STRICT;
INSERT INTO platform VALUES (1, 1, 1000000000, 10000000000);

CREATE TABLE workspaces (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  month_limit_nano INTEGER,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE members (
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','admin','member')),
  month_limit_nano INTEGER,
  disabled_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX members_user ON members(user_id);

CREATE TABLE invitations (
  id INTEGER PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','member')),
  invited_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  closed_at INTEGER
) STRICT;
CREATE INDEX invitations_workspace ON invitations(workspace_id) WHERE closed_at IS NULL;

CREATE TABLE providers (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('openrouter','openai','anthropic','compatible')),
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  key_cipher TEXT,
  key_hint TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;

CREATE TABLE ai_models (
  id INTEGER PRIMARY KEY,
  provider_id INTEGER NOT NULL REFERENCES providers(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  input_pico INTEGER NOT NULL CHECK (input_pico >= 0),
  output_pico INTEGER NOT NULL CHECK (output_pico >= 0),
  cache_read_pico INTEGER NOT NULL CHECK (cache_read_pico >= 0),
  cache_write_pico INTEGER NOT NULL CHECK (cache_write_pico >= 0),
  long_after_tokens INTEGER,
  long_multiplier INTEGER NOT NULL DEFAULT 1,
  context_tokens INTEGER,
  max_output_tokens INTEGER,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE UNIQUE INDEX ai_models_default ON ai_models(is_default) WHERE is_default = 1 AND deleted_at IS NULL;
CREATE UNIQUE INDEX ai_models_slug ON ai_models(provider_id, slug) WHERE deleted_at IS NULL;

CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.created_at,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;

CREATE TABLE folders (
  id INTEGER PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX folders_user ON folders(user_id, workspace_id);

CREATE TABLE chats (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  client_id TEXT NOT NULL,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  model_id INTEGER REFERENCES ai_models(id),
  head_id INTEGER,
  seq INTEGER NOT NULL DEFAULT 0,
  pinned_at INTEGER,
  archived_at INTEGER,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, client_id)
) STRICT;
CREATE INDEX chats_list ON chats(user_id, workspace_id, updated_at DESC);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chats(id),
  parent_id INTEGER,
  client_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('done','streaming','stopped','truncated','interrupted','failed')),
  error_code TEXT,
  model_id INTEGER REFERENCES ai_models(id),
  model_name TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER,
  UNIQUE (chat_id, client_id)
) STRICT;
CREATE INDEX messages_parent ON messages(chat_id, parent_id);
CREATE UNIQUE INDEX messages_active ON messages(chat_id) WHERE status = 'streaming';

CREATE TABLE chat_events (
  chat_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, seq)
) STRICT, WITHOUT ROWID;
CREATE INDEX chat_events_age ON chat_events(created_at);

CREATE VIRTUAL TABLE message_fts USING fts5(content, content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE title_fts USING fts5(title, content='chats', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER title_ai AFTER INSERT ON chats BEGIN
  INSERT INTO title_fts(rowid, title) VALUES (new.id, new.title);
END;
CREATE TRIGGER title_au AFTER UPDATE OF title ON chats BEGIN
  INSERT INTO title_fts(title_fts, rowid, title) VALUES ('delete', old.id, old.title);
  INSERT INTO title_fts(rowid, title) VALUES (new.id, new.title);
END;
CREATE TRIGGER title_ad AFTER DELETE ON chats BEGIN
  INSERT INTO title_fts(title_fts, rowid, title) VALUES ('delete', old.id, old.title);
END;
CREATE TRIGGER message_ad AFTER DELETE ON messages WHEN old.status <> 'streaming' BEGIN
  INSERT INTO message_fts(message_fts, rowid, content) VALUES ('delete', old.id, old.content);
END;

CREATE TABLE usage_calls (
  id INTEGER PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  chat_id INTEGER,
  message_id INTEGER,
  origin TEXT NOT NULL,
  funding TEXT NOT NULL,
  kind TEXT NOT NULL,
  provider_kind TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  model_slug TEXT NOT NULL,
  model_name TEXT NOT NULL,
  model_served TEXT,
  provider_request_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('held','sent','settled','void')),
  outcome TEXT,
  hold_nano INTEGER NOT NULL,
  cost_nano INTEGER,
  cost_source TEXT CHECK (cost_source IN ('provider','computed','estimated')),
  raw_usage TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER
) STRICT;
CREATE INDEX usage_calls_month ON usage_calls(workspace_id, user_id, created_at);
CREATE INDEX usage_calls_time ON usage_calls(created_at);
CREATE UNIQUE INDEX usage_calls_message ON usage_calls(message_id) WHERE message_id IS NOT NULL;

CREATE TABLE usage_entries (
  call_id INTEGER NOT NULL REFERENCES usage_calls(id),
  seq INTEGER NOT NULL,
  meter TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_pico INTEGER,
  amount_nano INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (call_id, seq)
) STRICT, WITHOUT ROWID;
CREATE TRIGGER usage_entries_no_update BEFORE UPDATE ON usage_entries BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER usage_entries_no_delete BEFORE DELETE ON usage_entries BEGIN SELECT RAISE(ABORT, 'append-only'); END;

CREATE VIEW spending AS
SELECT workspace_id, user_id, created_at,
  CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END AS nano
FROM usage_calls;

CREATE VIEW message_cards AS
SELECT m.id, m.chat_id, m.parent_id, m.client_id, m.role, m.content, m.status, m.error_code, m.model_id, m.model_name,
  m.created_at, m.finished_at - m.created_at AS duration_ms, u.provider_name, u.cost_nano,
  coalesce(u.cost_source = 'estimated', 0) AS estimated,
  (SELECT sum(quantity) FROM usage_entries e WHERE e.call_id = u.id AND e.meter IN ('input','cache_read','cache_write')) AS input_tokens,
  (SELECT sum(quantity) FROM usage_entries e WHERE e.call_id = u.id AND e.meter = 'output') AS output_tokens,
  (SELECT json_group_array(id) FROM
    (SELECT v.id FROM messages v WHERE v.chat_id = m.chat_id AND v.parent_id IS m.parent_id ORDER BY v.id)) AS versions
FROM messages m LEFT JOIN usage_calls u ON u.message_id = m.id;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
