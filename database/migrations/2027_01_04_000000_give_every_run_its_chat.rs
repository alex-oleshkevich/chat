use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE loop_runs ADD COLUMN chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL;
CREATE INDEX loop_runs_chat ON loop_runs(chat_id);
-- What the model reads instead of the content that people see.
ALTER TABLE messages ADD COLUMN prompt TEXT;

INSERT INTO chats (uid, workspace_id, user_id, client_id, title, model_id, web, kind, strange, heard_strangers, folder_id, apart,
  archived_at, created_at, updated_at)
SELECT lower(hex(randomblob(13))), l.workspace_id, l.user_id, 'run-' || r.id, l.title, m.model_id, l.web,
  CASE r.status WHEN 'done' THEN 'chat' ELSE 'loop' END, c.strange,
  c.heard_strangers OR EXISTS (SELECT 1 FROM connection_calls k WHERE k.chat_id = c.id)
    OR EXISTS (SELECT 1 FROM files f WHERE f.chat_id = c.id AND f.origin = 'upload')
    OR EXISTS (SELECT 1 FROM sources s JOIN messages o ON o.id = s.message_id WHERE o.chat_id = c.id),
  c.folder_id, c.apart,
  CASE WHEN r.status = 'done' AND EXISTS (SELECT 1 FROM loop_runs n WHERE n.loop_id = r.loop_id AND n.id > r.id AND n.status = 'done'
    AND NOT n.rehearsal) THEN r.created_at END,
  r.created_at, coalesce(r.finished_at, r.created_at)
FROM loop_runs r JOIN loops l ON l.id = r.loop_id JOIN chats c ON c.id = l.chat_id JOIN messages m ON m.id = r.message_id
WHERE r.status IN ('done','running') AND l.deleted_at IS NULL;

UPDATE loop_runs SET chat_id = c.id FROM loops l, chats c
WHERE l.id = loop_runs.loop_id AND c.user_id = l.user_id AND c.client_id = 'run-' || loop_runs.id;

-- What the person asked under a result goes with it.
WITH RECURSIVE said(chat_id, id) AS (
  SELECT r.chat_id, a.parent_id FROM loop_runs r JOIN messages a ON a.id = r.message_id WHERE r.chat_id IS NOT NULL
  UNION
  SELECT s.chat_id, m.id FROM said s JOIN messages m ON m.parent_id = s.id
)
UPDATE messages SET chat_id = said.chat_id FROM said WHERE said.id = messages.id;

UPDATE chats SET head_id = (SELECT max(id) FROM messages m WHERE m.chat_id = chats.id)
WHERE id IN (SELECT chat_id FROM loop_runs);

UPDATE chats SET client_id = 'run-' || uid WHERE id IN (SELECT chat_id FROM loop_runs);

CREATE TEMP TABLE asked AS
SELECT q.id, q.content, c.title FROM loop_runs r JOIN messages a ON a.id = r.message_id JOIN messages q ON q.id = a.parent_id
  JOIN chats c ON c.id = r.chat_id;
INSERT INTO message_fts(message_fts, rowid, content) SELECT 'delete', id, content FROM asked
WHERE id IN (SELECT id FROM message_fts_docsize);
UPDATE messages SET prompt = asked.content, content = asked.title, understood = 0 FROM asked WHERE asked.id = messages.id;
INSERT INTO message_fts(rowid, content) SELECT id, title FROM asked;
DELETE FROM meanings WHERE message_id IN (SELECT id FROM asked);
DROP TABLE asked;

UPDATE files SET chat_id = m.chat_id FROM message_files o, messages m
WHERE o.file_id = files.id AND m.id = o.message_id AND files.chat_id IN (SELECT chat_id FROM loops)
  AND m.chat_id IN (SELECT chat_id FROM loop_runs);
UPDATE artifacts SET chat_id = m.chat_id FROM artifact_versions v, messages m
WHERE v.artifact_id = artifacts.id AND m.id = v.message_id AND artifacts.chat_id IN (SELECT chat_id FROM loops)
  AND m.chat_id IN (SELECT chat_id FROM loop_runs);
UPDATE videos SET chat_id = m.chat_id FROM messages m WHERE m.id = videos.message_id AND m.chat_id <> videos.chat_id;
UPDATE usage_calls SET chat_id = m.chat_id FROM messages m WHERE m.id = usage_calls.message_id AND m.chat_id <> usage_calls.chat_id;

UPDATE notices SET link = '/c/' || c.uid FROM loop_runs r, chats c
WHERE notices.kind = 'loop' AND notices.link LIKE '/loops/%?run=%' AND c.id = r.chat_id
  AND r.id = CAST(substr(notices.link, instr(notices.link, '?run=') + 5) AS INTEGER);

DROP VIEW message_cards;
CREATE VIEW message_cards AS
SELECT m.id, m.chat_id, m.parent_id, m.client_id, m.role, m.content, m.prompt IS NOT NULL AS by_task, m.status, m.error_code, m.model_id, m.model_name,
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
    FROM videos w WHERE w.message_id = m.id AND w.status <> 'done') AS videos,
  (SELECT json_object('state', r.state, 'size', r.size, 'incomplete', json(iif(r.incomplete, 'true', 'false')),
      'part', (SELECT max(f.part) FROM research_findings f WHERE f.research_id = r.id), 'parts', json_array_length(r.plan, '$.parts'))
    FROM researches r WHERE r.answer_id = m.id) AS research
FROM messages m;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
