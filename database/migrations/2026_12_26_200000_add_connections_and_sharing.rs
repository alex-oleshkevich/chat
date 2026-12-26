use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE connections (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  icon TEXT NOT NULL,
  auth TEXT NOT NULL CHECK (auth IN ('none','key','oauth')),
  secret_cipher TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok','login','down')),
  problem TEXT,
  shared INTEGER NOT NULL DEFAULT 0,
  in_chats INTEGER NOT NULL DEFAULT 1,
  in_rooms INTEGER NOT NULL DEFAULT 0,
  in_loops INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
) STRICT;
CREATE INDEX connections_user ON connections(user_id, workspace_id);
CREATE INDEX connections_shared ON connections(workspace_id) WHERE shared = 1;

CREATE TABLE connection_tools (
  connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  about TEXT NOT NULL,
  input_schema TEXT NOT NULL,
  reads_only INTEGER NOT NULL,
  destroys INTEGER NOT NULL,
  screen TEXT,
  for_model INTEGER NOT NULL DEFAULT 1,
  permission TEXT NOT NULL CHECK (permission IN ('auto','ask','never')),
  PRIMARY KEY (connection_id, name)
) STRICT, WITHOUT ROWID;

CREATE TABLE connection_calls (
  id INTEGER PRIMARY KEY,
  connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  tool TEXT NOT NULL,
  words TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('done','failed','refused')),
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX connection_calls_connection ON connection_calls(connection_id, id DESC);
CREATE INDEX connection_calls_chat ON connection_calls(chat_id);

CREATE TABLE connector_clients (
  host TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  secret_cipher TEXT
) STRICT, WITHOUT ROWID;

CREATE TABLE screens (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  connection_id INTEGER REFERENCES connections(id) ON DELETE SET NULL,
  service TEXT NOT NULL,
  host TEXT NOT NULL,
  tool TEXT NOT NULL,
  html TEXT NOT NULL,
  meta TEXT NOT NULL,
  input TEXT NOT NULL,
  result TEXT NOT NULL,
  height INTEGER,
  PRIMARY KEY (message_id, call_id)
) STRICT;

ALTER TABLE chats ADD COLUMN connections TEXT;
ALTER TABLE messages ADD COLUMN user_id INTEGER REFERENCES users(id);
ALTER TABLE messages ADD COLUMN form TEXT;

CREATE TABLE chat_links (
  chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  live INTEGER NOT NULL,
  message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  with_files INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE chat_invites (
  id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('writer','reader')),
  created_at INTEGER NOT NULL,
  UNIQUE (chat_id, email)
) STRICT;

DROP VIEW message_cards;
CREATE VIEW message_cards AS
SELECT m.id, m.chat_id, m.parent_id, m.client_id, m.role, m.content, m.status, m.error_code, m.model_id, m.model_name,
  m.created_at, m.finished_at - m.created_at AS duration_ms,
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
  (SELECT v.title FROM message_skills k JOIN skill_versions v ON v.skill_id = k.skill_id AND v.number = k.number
    WHERE k.message_id = m.id) AS skill,
  m.user_id, (SELECT name FROM users p WHERE p.id = m.user_id) AS author, m.form,
  (SELECT json_group_array(json_object('call_id', s.call_id, 'connection', s.service, 'host', s.host, 'height', s.height))
    FROM screens s WHERE s.message_id = m.id) AS screens
FROM messages m;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
