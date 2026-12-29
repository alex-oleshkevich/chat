use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
CREATE TABLE researches (
  id INTEGER PRIMARY KEY,
  answer_id INTEGER NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('searching','writing','done','stopped','failed')),
  size TEXT NOT NULL CHECK (size IN ('short','usual','detailed')),
  most_nano INTEGER NOT NULL,
  report_nano INTEGER NOT NULL,
  most_minutes INTEGER NOT NULL,
  gather_model_id INTEGER NOT NULL REFERENCES ai_models(id),
  write_model_id INTEGER NOT NULL REFERENCES ai_models(id),
  plan TEXT CHECK (json_valid(plan)),
  attempt INTEGER NOT NULL DEFAULT 1,
  worked_ms INTEGER NOT NULL DEFAULT 0,
  incomplete INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  finished_at INTEGER
) STRICT;
CREATE UNIQUE INDEX researches_running ON researches(user_id) WHERE state IN ('searching','writing');
CREATE UNIQUE INDEX researches_client ON researches(user_id, client_id) WHERE client_id IS NOT NULL;

CREATE TABLE research_findings (
  research_id INTEGER NOT NULL REFERENCES researches(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  part INTEGER,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (research_id, seq)
) STRICT, WITHOUT ROWID;

ALTER TABLE sources ADD COLUMN opened_at INTEGER;
ALTER TABLE usage_calls ADD COLUMN is_research INTEGER NOT NULL DEFAULT 0;

-- What running researches have set aside and not spent, in our prices. While they search, the report has its own part.
CREATE VIEW research_reserves AS
SELECT answer_id, user_id, max(left_nano, 0) AS left_nano,
  max(left_nano - iif(state = 'searching', report_nano, 0), 0) AS free_nano
FROM (SELECT r.answer_id, r.user_id, r.state, r.report_nano, r.most_nano - (
    SELECT coalesce(sum((CASE u.status WHEN 'settled' THEN u.cost_nano WHEN 'void' THEN 0 ELSE u.hold_nano END) * u.markup_permille / 1000), 0)
    FROM usage_calls u WHERE u.message_id = r.answer_id AND u.funding = 'platform_key') AS left_nano
  FROM researches r WHERE r.state IN ('searching','writing'));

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
