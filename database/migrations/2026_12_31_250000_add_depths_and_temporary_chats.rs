use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE chats ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0;
CREATE INDEX chats_temporary ON chats(updated_at) WHERE temporary = 1;

ALTER TABLE files ADD COLUMN with_question INTEGER NOT NULL DEFAULT 0;

ALTER TABLE ai_models ADD COLUMN thinks INTEGER NOT NULL DEFAULT 0;
DROP VIEW available_models;
CREATE VIEW available_models AS
SELECT m.id, m.provider_id, m.slug, m.name, m.input_pico, m.output_pico, m.cache_read_pico, m.cache_write_pico,
  m.long_after_tokens, m.long_multiplier, m.context_tokens, m.max_output_tokens, m.is_default, m.featured, m.created_at,
  m.kind AS purpose, m.sees_images, m.uses_tools, m.thinks, m.unit_nano, m.lengths, m.checked_at, m.problem,
  p.name AS provider_name, p.kind, p.base_url, p.key_cipher, 0 AS on_own_key
FROM ai_models m JOIN providers p ON p.id = m.provider_id
WHERE m.deleted_at IS NULL AND p.deleted_at IS NULL;

ALTER TABLE messages ADD COLUMN depth TEXT NOT NULL DEFAULT 'usual' CHECK (depth IN ('usual','think','research'));
DROP VIEW message_cards;
CREATE VIEW message_cards AS
SELECT m.id, m.chat_id, m.parent_id, m.client_id, m.role, m.content, m.status, m.error_code, m.model_id, m.model_name,
  m.stands_in_for, m.depth,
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
