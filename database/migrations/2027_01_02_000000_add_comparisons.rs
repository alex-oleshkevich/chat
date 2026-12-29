use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE comparisons (
  id INTEGER PRIMARY KEY,
  question_id INTEGER NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  picked_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  decided INTEGER NOT NULL DEFAULT 0,
  differences TEXT,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX comparisons_picked ON comparisons(picked_id);

ALTER TABLE chats ADD COLUMN compare TEXT;
ALTER TABLE messages ADD COLUMN comparison_id INTEGER REFERENCES comparisons(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN place INTEGER NOT NULL DEFAULT 0;
CREATE INDEX messages_comparison ON messages(comparison_id) WHERE comparison_id IS NOT NULL;
DROP INDEX messages_active;
CREATE UNIQUE INDEX messages_active ON messages(chat_id, place) WHERE status = 'streaming';

DROP VIEW message_cards;
CREATE VIEW message_cards AS
SELECT m.id, m.chat_id, m.parent_id, m.client_id, m.role, m.content, m.status, m.error_code, m.model_id, m.model_name,
  m.stands_in_for, m.depth,
  m.created_at, m.finished_at - m.created_at AS duration_ms,
  (SELECT json_group_array(id) FROM
    (SELECT v.id FROM messages v WHERE v.chat_id = m.chat_id AND v.parent_id IS m.parent_id
       AND (v.comparison_id IS NULL OR v.id = iif(v.comparison_id IS m.comparison_id, m.id,
         (SELECT k.picked_id FROM comparisons k WHERE k.id = v.comparison_id)))
     ORDER BY v.id)) AS versions,
  m.comparison_id,
  (SELECT json_object('id', k.id, 'place', m.place, 'picked_id', k.picked_id, 'decided', json(iif(k.decided, 'true', 'false')))
    FROM comparisons k WHERE k.id = m.comparison_id) AS comparison,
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
  iif(m.pointed IS NULL, NULL, json_object('artifact', m.pointed ->> 'artifact', 'title', m.pointed ->> 'title',
    'name', m.pointed ->> 'name')) AS pointed,
  (SELECT json_group_array(json_object('call_id', s.call_id, 'connection', s.service, 'host', s.host, 'height', s.height))
    FROM screens s WHERE s.message_id = m.id) AS screens,
  (SELECT json_group_array(json_object('id', w.id, 'title', w.prompt, 'failed', json(iif(w.status = 'failed', 'true', 'false'))))
    FROM videos w WHERE w.message_id = m.id AND w.status <> 'done') AS videos
FROM messages m;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
