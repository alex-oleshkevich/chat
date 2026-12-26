use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
DROP VIEW message_cards;
DROP VIEW available_models;
DROP INDEX usage_calls_message;
CREATE INDEX usage_calls_message ON usage_calls(message_id) WHERE message_id IS NOT NULL;

ALTER TABLE ai_models ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat'
  CHECK (kind IN ('chat','image','video','speech','transcription','embedding'));
ALTER TABLE ai_models ADD COLUMN sees_images INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ai_models ADD COLUMN uses_tools INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ai_models ADD COLUMN unit_nano INTEGER;
ALTER TABLE ai_models ADD COLUMN checked_at INTEGER;
ALTER TABLE ai_models ADD COLUMN problem TEXT;
ALTER TABLE providers ADD COLUMN checked_at INTEGER;
ALTER TABLE providers ADD COLUMN problem TEXT;
ALTER TABLE providers ADD COLUMN balance_nano INTEGER;

CREATE TABLE model_roles (
  role TEXT PRIMARY KEY,
  model_id INTEGER REFERENCES ai_models(id),
  spare_id INTEGER REFERENCES ai_models(id)
) STRICT, WITHOUT ROWID;

CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.created_at,
  m.kind AS purpose, m.sees_images, m.uses_tools, m.unit_nano, m.checked_at, m.problem,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;

ALTER TABLE chats ADD COLUMN web INTEGER NOT NULL DEFAULT 1;

CREATE TABLE chat_members (
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('writer','reader')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX chat_members_user ON chat_members(user_id);

CREATE VIEW chat_access AS
SELECT id AS chat_id, user_id, 'owner' AS role FROM chats WHERE deleted_at IS NULL
UNION ALL
SELECT m.chat_id, m.user_id, m.role FROM chat_members m JOIN chats c ON c.id = m.chat_id WHERE c.deleted_at IS NULL;

CREATE TABLE files (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  parent_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','video','audio','pdf','sheet','document','text','other')),
  origin TEXT NOT NULL CHECK (origin IN ('upload','generated','edited')),
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  prompt TEXT,
  model_name TEXT,
  text TEXT,
  note TEXT,
  starred INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE INDEX files_user ON files(user_id, workspace_id, created_at DESC);
CREATE INDEX files_chat ON files(chat_id);

CREATE TABLE message_files (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, file_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE message_steps (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  tool TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','asking','done','failed','refused')),
  detail TEXT,
  PRIMARY KEY (message_id, call_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE sources (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, number)
) STRICT, WITHOUT ROWID;

CREATE TABLE artifacts (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('page','document','sheet','drawing','diagram','code')),
  title TEXT NOT NULL,
  access TEXT NOT NULL DEFAULT 'private' CHECK (access IN ('private','workspace','link')),
  token TEXT UNIQUE,
  starred INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE INDEX artifacts_user ON artifacts(user_id, workspace_id, updated_at DESC);
CREATE INDEX artifacts_chat ON artifacts(chat_id);

CREATE TABLE artifact_versions (
  artifact_id INTEGER NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  content TEXT NOT NULL,
  note TEXT NOT NULL,
  author TEXT NOT NULL,
  message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (artifact_id, number)
) STRICT, WITHOUT ROWID;
CREATE INDEX artifact_versions_message ON artifact_versions(message_id) WHERE message_id IS NOT NULL;

CREATE VIEW message_cards AS
SELECT m.id, m.chat_id, m.parent_id, m.client_id, m.role, m.content, m.status, m.error_code, m.model_id, m.model_name,
  m.created_at, m.finished_at - m.created_at AS duration_ms, u.provider_name,
  (SELECT sum(c.cost_nano) FROM usage_calls c WHERE c.message_id = m.id) AS cost_nano,
  coalesce(u.cost_source = 'estimated', 0) AS estimated,
  (SELECT sum(quantity) FROM usage_entries e WHERE e.call_id = u.id AND e.meter IN ('input','cache_read','cache_write')) AS input_tokens,
  (SELECT sum(quantity) FROM usage_entries e WHERE e.call_id = u.id AND e.meter = 'output') AS output_tokens,
  (SELECT json_group_array(id) FROM
    (SELECT v.id FROM messages v WHERE v.chat_id = m.chat_id AND v.parent_id IS m.parent_id ORDER BY v.id)) AS versions,
  (SELECT json_group_array(json_object('uid', f.uid, 'name', f.name, 'kind', f.kind, 'mime', f.mime, 'bytes', f.bytes,
      'width', f.width, 'height', f.height, 'note', f.note, 'origin', f.origin))
    FROM message_files mf JOIN files f ON f.id = mf.file_id WHERE mf.message_id = m.id AND f.deleted_at IS NULL) AS files,
  (SELECT json_group_array(json(step)) FROM
    (SELECT json_object('call_id', s.call_id, 'seq', s.seq, 'tool', s.tool, 'title', s.title, 'status', s.status,
      'detail', json(coalesce(s.detail, 'null'))) AS step
     FROM message_steps s WHERE s.message_id = m.id ORDER BY s.seq)) AS steps,
  (SELECT json_group_array(json_object('number', s.number, 'url', s.url, 'title', s.title)) FROM sources s
    WHERE s.message_id = m.id) AS sources,
  (SELECT json_group_array(json_object('uid', a.uid, 'title', a.title, 'kind', a.kind, 'number', v.number))
    FROM artifact_versions v JOIN artifacts a ON a.id = v.artifact_id
    WHERE v.message_id = m.id AND a.deleted_at IS NULL) AS artifacts,
  (SELECT json_group_array(json_object('kind', c.kind, 'model', c.model_name, 'cost_nano', c.cost_nano))
    FROM usage_calls c WHERE c.message_id = m.id AND c.origin = 'tool' AND c.cost_nano IS NOT NULL) AS extras
FROM messages m LEFT JOIN usage_calls u ON u.message_id = m.id AND u.origin = 'chat';
"
    )
    .unprepared()
    .await?;

    Ok(())
}
