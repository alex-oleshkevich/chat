use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE chats ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat','loop'));
ALTER TABLE chats ADD COLUMN named INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN memory_on INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN notify TEXT NOT NULL DEFAULT '';
ALTER TABLE platform ADD COLUMN push_key_cipher TEXT;

CREATE TABLE loops (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  chat_id INTEGER NOT NULL REFERENCES chats(id),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  model_id INTEGER REFERENCES ai_models(id),
  web INTEGER NOT NULL DEFAULT 1,
  cadence TEXT NOT NULL,
  timezone TEXT NOT NULL,
  only_changes INTEGER NOT NULL DEFAULT 0,
  run_limit_nano INTEGER NOT NULL,
  month_limit_nano INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('on','paused','stopped')),
  next_at INTEGER,
  failures INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE INDEX loops_user ON loops(user_id, workspace_id);
CREATE INDEX loops_due ON loops(next_at) WHERE state = 'on' AND deleted_at IS NULL;

CREATE TABLE loop_runs (
  id INTEGER PRIMARY KEY,
  loop_id INTEGER NOT NULL REFERENCES loops(id) ON DELETE CASCADE,
  due_at INTEGER NOT NULL,
  rehearsal INTEGER NOT NULL DEFAULT 0,
  message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('running','done','same','failed')),
  reason TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER,
  UNIQUE (loop_id, due_at)
) STRICT;
CREATE INDEX loop_runs_message ON loop_runs(message_id);

CREATE TABLE notices (
  id INTEGER PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NOT NULL,
  ref TEXT,
  needs INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER,
  done_at INTEGER,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX notices_user ON notices(user_id, created_at DESC);
CREATE UNIQUE INDEX notices_ref ON notices(user_id, ref) WHERE ref IS NOT NULL;

CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE limit_requests (
  id INTEGER PRIMARY KEY,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  limit_nano INTEGER NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','granted','refused')),
  created_at INTEGER NOT NULL,
  closed_at INTEGER
) STRICT;

CREATE TABLE skills (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  shared INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE INDEX skills_workspace ON skills(workspace_id, user_id);

CREATE TABLE skill_versions (
  skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  about TEXT NOT NULL,
  instructions TEXT NOT NULL,
  fields TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (skill_id, number)
) STRICT, WITHOUT ROWID;

CREATE TABLE message_skills (
  message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  skill_id INTEGER NOT NULL,
  number INTEGER NOT NULL,
  FOREIGN KEY (skill_id, number) REFERENCES skill_versions(skill_id, number) ON DELETE CASCADE
) STRICT;

CREATE TABLE facts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  text TEXT NOT NULL,
  chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX facts_user ON facts(user_id, workspace_id);

DROP VIEW message_cards;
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
    FROM usage_calls c WHERE c.message_id = m.id AND c.origin = 'tool' AND c.cost_nano IS NOT NULL) AS extras,
  (SELECT v.title FROM message_skills k JOIN skill_versions v ON v.skill_id = k.skill_id AND v.number = k.number
    WHERE k.message_id = m.id) AS skill
FROM messages m LEFT JOIN usage_calls u ON u.message_id = m.id AND u.origin = 'chat';
"
    )
    .unprepared()
    .await?;

    Ok(())
}
