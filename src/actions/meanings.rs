use std::collections::{BTreeSet, HashSet};
use std::time::Duration;

use laravel::db;
use laravel::prelude::*;
use serde::Serialize;
use serde_json::json;
use tokio::task::spawn_blocking;

use crate::actions::{budgets, media, plans};
use crate::models::{AiModel, Job, Purpose};
use crate::support::clock::now_ms;
use crate::support::price::estimate_tokens;
use crate::support::turn;

const PART_CHARS: usize = 1200;
const MOST_PARTS: usize = 400;
const AT_ONCE: usize = 64;
const ROUNDS: usize = 20;
/// Everybody who decides something waits for one portion.
const FORGET_AT_ONCE: i64 = 50;
/// Texts further from the question than this have nothing in common with it.
const LEAST_ALIKE: f32 = 0.45;
/// How much worse than the best one a find may be.
const SPREAD: f32 = 0.15;
/// Models put random letters near each other, so a question nearer to these than to a text has no meaning.
const NONSENSE: &str = "qzx vbnk wjrp";
const DOUBT: f32 = 0.02;
/// A shorter word without a digit is in every text.
const SHORTEST_WORD: usize = 4;

pub async fn model() -> laravel::Result<Option<AiModel>> {
    let (purpose, job) = (Purpose::Embedding, Job::Embedding);

    db::query!(
        "SELECT m.* FROM available_models m LEFT JOIN model_roles r ON r.role = {job}
         WHERE m.purpose = {purpose} ORDER BY m.id IS NOT DISTINCT FROM r.model_id DESC, m.id LIMIT 1"
    )
    .select_one_as()
    .await
}

#[derive(db::FromRow)]
struct Waiting {
    message_id: Option<i64>,
    file_id: Option<i64>,
    user_id: i64,
    workspace_id: i64,
    text: String,
}

/// Turns new messages and files into vectors, a few at a time.
pub async fn understand() -> laravel::Result<()> {
    let Some(model) = model().await? else {
        return Ok(());
    };
    forget_other_models(&model.slug).await?;

    let over = over().await?;
    for _ in 0..ROUNDS {
        let waiting = waiting(&over).await?;
        if waiting.is_empty() {
            break;
        }
        // Only the owner's work is measured together, so that every sum belongs to one person.
        let user_id = waiting[0].user_id;
        for batch in batches(waiting.into_iter().filter(|text| text.user_id == user_id)) {
            // A batch costs a small part of a cent, so it is enough to stop before the next one.
            if budgets::left_for_house().await? <= 0 {
                return Ok(());
            }
            learn(&model, batch).await?;
        }
    }

    Ok(())
}

async fn forget_other_models(slug: &str) -> laravel::Result<()> {
    while forget_some(slug).await? {}

    Ok(())
}

/// Every text loses its vectors and waits to be understood again in one step, so a failure leaves none without both.
/// An answer that is being written is left for the next time: nothing else may hold its row.
async fn forget_some(slug: &str) -> laravel::Result<bool> {
    turn::write(async |_| {
        let old: Vec<(Option<i64>, Option<i64>)> = db::query!(
            "SELECT DISTINCT message_id, file_id FROM (
               (SELECT s.message_id, s.file_id FROM meanings s LEFT JOIN messages m ON m.id = s.message_id
                WHERE s.model < {slug} AND m.status IS DISTINCT FROM 'streaming' ORDER BY s.model LIMIT {FORGET_AT_ONCE})
               UNION ALL
               (SELECT s.message_id, s.file_id FROM meanings s LEFT JOIN messages m ON m.id = s.message_id
                WHERE s.model > {slug} AND m.status IS DISTINCT FROM 'streaming' ORDER BY s.model LIMIT {FORGET_AT_ONCE}))"
        )
        .select_as()
        .await?;

        for (message_id, file_id) in &old {
            db::query!("DELETE FROM meanings WHERE message_id = {message_id} OR file_id = {file_id}")
                .delete()
                .await?;
            db::query!("UPDATE messages SET understood = false WHERE id = {message_id}")
                .update()
                .await?;
            db::query!("UPDATE files SET understood = false WHERE id = {file_id}")
                .update()
                .await?;
        }

        Ok(!old.is_empty())
    })
    .await
}

/// People whose plan is used up, as a JSON list. Nothing is spent on them, and their texts wait until the plan is there again.
async fn over() -> laravel::Result<String> {
    let owners: Vec<i64> = db::query!(
        "SELECT user_id FROM chats WHERE id = ANY (ARRAY(SELECT DISTINCT chat_id FROM messages WHERE NOT understood AND NOT taken AND copied_from IS NULL))
         UNION SELECT user_id FROM files WHERE NOT understood AND NOT taken"
    )
    .select_as()
    .await?;
    let mut over = Vec::new();
    for owner in owners {
        if plans::standing(owner).await?.is_over() {
            over.push(owner);
        }
    }

    Ok(json!(over).to_string())
}

/// Words from a shared link of another person stay out: a find brings them into other chats, where they would look like the
/// person's own.
async fn waiting(over: &str) -> laravel::Result<Vec<Waiting>> {
    db::query!(
        "SELECT * FROM (SELECT m.id AS message_id, NULL::bigint AS file_id, c.user_id, c.workspace_id, m.content AS text
           FROM messages m JOIN chats c ON c.id = m.chat_id JOIN users u ON u.id = c.user_id
           WHERE c.user_id NOT IN (SELECT json_array_elements_text({over}::json)::bigint) AND NOT m.understood AND NOT m.taken AND m.copied_from IS NULL AND m.status <> 'streaming' AND NOT c.temporary AND u.blocked_at IS NULL
             AND (c.deleted_at IS NULL OR EXISTS (SELECT 1 FROM messages k JOIN chats l ON l.id = k.chat_id
               WHERE k.copied_from = m.id AND l.deleted_at IS NULL)) ORDER BY m.id LIMIT 32)
         UNION ALL
         SELECT * FROM (SELECT NULL::bigint, f.id, f.user_id, f.workspace_id, coalesce(f.text, '') FROM files f
           JOIN users u ON u.id = f.user_id WHERE f.user_id NOT IN (SELECT json_array_elements_text({over}::json)::bigint) AND NOT f.understood AND NOT f.taken AND f.deleted_at IS NULL AND u.blocked_at IS NULL
             AND coalesce(f.chat_id, 0) NOT IN (SELECT id FROM chats WHERE temporary) ORDER BY f.id LIMIT 4)"
    )
    .select_as()
    .await
}

struct Part {
    message_id: Option<i64>,
    file_id: Option<i64>,
    part: i64,
    text: String,
}

struct Batch {
    user_id: i64,
    workspace_id: i64,
    parts: Vec<Part>,
    messages: Vec<i64>,
    files: Vec<i64>,
}

/// Every text is whole in one batch, so a failed batch is simply tried again.
fn batches(waiting: impl Iterator<Item = Waiting>) -> Vec<Batch> {
    let mut batches: Vec<Batch> = Vec::new();
    for text in waiting {
        let parts = parts(&text.text).into_iter().zip(0..).map(|(piece, part)| Part {
            message_id: text.message_id,
            file_id: text.file_id,
            part,
            text: piece,
        });
        if batches.last().is_none_or(|batch| batch.parts.len() >= AT_ONCE) {
            batches.push(Batch {
                user_id: text.user_id,
                workspace_id: text.workspace_id,
                parts: Vec::new(),
                messages: Vec::new(),
                files: Vec::new(),
            });
        }
        let batch = batches.last_mut().unwrap();
        batch.parts.extend(parts);
        batch.messages.extend(text.message_id);
        batch.files.extend(text.file_id);
    }

    batches
}

async fn learn(model: &AiModel, batch: Batch) -> laravel::Result<()> {
    let mut vectors = Vec::with_capacity(batch.parts.len());
    let (mut cost, mut source) = (0, "provider");
    for some in batch.parts.chunks(AT_ONCE) {
        let texts: Vec<&str> = some.iter().map(|part| part.text.as_str()).collect();
        let (more, nano) = embed(model, &texts).await?;
        vectors.extend(more);
        cost += nano.unwrap_or_else(|| {
            source = "estimated";
            price_of(model, &texts)
        });
    }

    let (user_id, workspace_id, now) = (batch.user_id, batch.workspace_id, now_ms());
    turn::write(async |_| {
        for (part, vector) in batch.parts.iter().zip(&vectors) {
            let packed = pack(vector);
            db::query!(
                "INSERT INTO meanings (message_id, file_id, part, model, vector)
                 VALUES ({part.message_id}, {part.file_id}, {part.part}, {model.slug}, {packed})"
            )
            .insert()
            .await?;
        }
        for id in &batch.messages {
            db::query!("UPDATE messages SET understood = true WHERE id = {id}")
                .update()
                .await?;
        }
        for id in &batch.files {
            db::query!("UPDATE files SET understood = true WHERE id = {id}").update().await?;
        }
        if cost > 0 {
            // The service pays for this itself: a person did not ask for it, so it does not touch their plan.
            db::query!(
                "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
                   model_name, status, outcome, hold_nano, cost_nano, cost_source, created_at, finished_at)
                 VALUES ({workspace_id}, {user_id}, 'search', 'house', 'embedding', {model.kind}, {model.provider_name}, {model.slug},
                   {model.name}, 'settled', 'ok', 0, {cost}, {source}, {now}, {now})"
            )
            .insert()
            .await?;
        }

        Ok(())
    })
    .await
}

/// How near every line is to the question, from 0 to 1.
pub async fn compare(model: &AiModel, question: &str, lines: &[&str]) -> laravel::Result<(Vec<f32>, Option<i64>)> {
    let texts: Vec<&str> = std::iter::once(question).chain(lines.iter().copied()).collect();
    let (vectors, cost) = embed(model, &texts).await?;
    let question = pack(&vectors[0]);

    Ok((
        vectors[1..]
            .iter()
            .map(|line| alike(&question, &pack(line)).max(0.0))
            .collect(),
        cost,
    ))
}

/// What the texts should cost when the provider does not say it.
fn price_of(model: &AiModel, texts: &[&str]) -> i64 {
    let letters = texts.iter().map(|text| text.chars().count()).sum();

    estimate_tokens(letters).cast_signed().saturating_mul(model.input_pico) / 1000
}

async fn embed(model: &AiModel, texts: &[&str]) -> laravel::Result<(Vec<Vec<f32>>, Option<i64>)> {
    if texts.is_empty() {
        return Ok((Vec::new(), Some(0)));
    }
    let body = json!({ "model": model.slug, "input": texts });
    let answer = media::call(model, "/embeddings", &body, Duration::from_secs(60)).await?;
    let vectors: Vec<Vec<f32>> = answer["data"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|item| serde_json::from_value(item["embedding"].clone()))
        .collect::<Result<_, _>>()?;
    if vectors.len() != texts.len() {
        laravel::abort!(
            502,
            "The model gave {} vectors for {} texts.",
            vectors.len(),
            texts.len()
        );
    }
    let usage = &answer["usage"];
    let by_tokens = usage["total_tokens"]
        .as_i64()
        .map(|tokens| tokens.saturating_mul(model.input_pico) / 1000);
    let cost = media::nano(usage).or(by_tokens);

    Ok((vectors, cost))
}

/// One byte for a number is enough to compare directions and takes four times less room.
#[expect(clippy::cast_possible_truncation, reason = "the numbers are between -127 and 127")]
fn pack(vector: &[f32]) -> Vec<u8> {
    let most = vector
        .iter()
        .fold(f32::MIN_POSITIVE, |most, number| most.max(number.abs()));

    vector
        .iter()
        .map(|number| ((number / most * 127.0).round() as i8).cast_unsigned())
        .collect()
}

fn alike(one: &[u8], other: &[u8]) -> f32 {
    let (mut dot, mut left, mut right) = (0_i32, 0_i32, 0_i32);
    for (one, other) in one.iter().zip(other) {
        let (one, other) = (i32::from(one.cast_signed()), i32::from(other.cast_signed()));
        dot += one * other;
        left += one * one;
        right += other * other;
    }

    dot as f32 / ((left as f32) * (right as f32)).sqrt().max(1.0)
}

/// Pieces of a text that end at the end of a line or a sentence where possible.
pub fn parts(text: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut rest = text.trim();
    while !rest.is_empty() && parts.len() < MOST_PARTS {
        let end = rest.char_indices().nth(PART_CHARS).map_or(rest.len(), |(at, _)| at);
        let cut = if end == rest.len() {
            end
        } else {
            let half = rest.floor_char_boundary(end / 2);
            ["\n", ". ", "! ", "? ", " "]
                .iter()
                .find_map(|mark| rest[half..end].rfind(mark).map(|at| half + at + mark.len()))
                .unwrap_or(end)
        };
        parts.push(rest[..cut].trim().to_owned());
        rest = rest[cut..].trim_start();
    }

    parts
}

/// Where to look.
pub enum Shelf {
    /// Everything this person can open. Only for their own search: a model must not see over the borders of folders.
    Everything { workspace_id: i64 },
    /// The chats and files outside of all folders.
    Common { workspace_id: i64 },
    /// The chats of one folder with their files, and the files put into it.
    Inside(i64),
    /// The files put into one folder.
    Folder(i64),
}

#[derive(Debug, Serialize, db::FromRow)]
pub struct Find {
    pub chat_uid: Option<String>,
    pub message_id: Option<i64>,
    pub file_uid: Option<String>,
    pub title: String,
    pub text: String,
    pub updated_at: i64,
}

impl Find {
    /// In the same chat or file.
    pub fn is_beside(&self, other: &Self) -> bool {
        self.chat_uid == other.chat_uid && self.file_uid == other.file_uid
    }
}

#[derive(db::FromRow)]
struct Known {
    message_id: Option<i64>,
    file_id: Option<i64>,
    part: i64,
    vector: Vec<u8>,
}

pub async fn find(user_id: i64, shelf: &Shelf, question: &str, most: usize) -> laravel::Result<Vec<(i64, Find)>> {
    let Some(model) = model().await? else {
        return Ok(Vec::new());
    };
    if plans::standing(user_id).await?.is_over() {
        return Ok(Vec::new());
    }
    // shortcut: a question costs about a ten-millionth of a dollar and is not written down; count it when models get dear.
    let (vectors, _) = embed(&model, &[question, NONSENSE]).await?;
    let (wanted, nonsense) = (pack(&vectors[0]), pack(&vectors[1]));
    let floor = LEAST_ALIKE.max(alike(&wanted, &nonsense) - DOUBT);

    // shortcut: every vector of the person is compared, a few milliseconds for ten thousand texts; take pgvector when it is felt.
    let known: Vec<Known> = match shelf {
        Shelf::Everything { workspace_id } => {
            db::query!(
                "SELECT min(m.id) AS message_id, s.file_id, s.part, s.vector FROM chats c
                   JOIN chat_access a ON a.chat_id = c.id AND a.user_id = {user_id} JOIN messages m ON m.chat_id = c.id
                   JOIN meanings s ON s.message_id = coalesce(m.copied_from, m.id)
                 WHERE s.model = {model.slug} AND c.deleted_at IS NULL AND c.kind = 'chat' AND NOT c.temporary AND (a.role <> 'owner' OR c.workspace_id = {workspace_id})
                 GROUP BY s.id
                 UNION ALL
                 SELECT s.message_id, s.file_id, s.part, s.vector FROM meanings s JOIN files f ON f.id = s.file_id
                 WHERE s.model = {model.slug} AND f.user_id = {user_id} AND f.workspace_id = {workspace_id} AND f.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM chats t WHERE t.id = f.chat_id AND t.temporary)"
            )
            .select_as()
            .await?
        }
        Shelf::Common { workspace_id } => {
            db::query!(
                "SELECT min(m.id) AS message_id, s.file_id, s.part, s.vector FROM chats c
                   JOIN chat_access a ON a.chat_id = c.id AND a.user_id = {user_id} JOIN messages m ON m.chat_id = c.id
                   JOIN meanings s ON s.message_id = coalesce(m.copied_from, m.id)
                 WHERE s.model = {model.slug} AND c.deleted_at IS NULL AND c.kind = 'chat' AND NOT c.temporary AND (a.role <> 'owner' OR c.workspace_id = {workspace_id})
                   AND c.folder_id IS NULL AND NOT c.apart
                 GROUP BY s.id
                 UNION ALL
                 SELECT s.message_id, s.file_id, s.part, s.vector FROM meanings s JOIN files f ON f.id = s.file_id
                 WHERE s.model = {model.slug} AND f.user_id = {user_id} AND f.workspace_id = {workspace_id} AND f.deleted_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM file_borders b WHERE b.file_id = f.id)"
            )
            .select_as()
            .await?
        }
        Shelf::Inside(folder_id) => {
            db::query!(
                "SELECT min(m.id) AS message_id, s.file_id, s.part, s.vector FROM chats c JOIN messages m ON m.chat_id = c.id
                   JOIN meanings s ON s.message_id = coalesce(m.copied_from, m.id)
                 WHERE s.model = {model.slug} AND c.folder_id = {folder_id} AND c.user_id = {user_id} AND c.deleted_at IS NULL AND c.kind = 'chat'
                 GROUP BY s.id
                 UNION ALL
                 SELECT s.message_id, s.file_id, s.part, s.vector FROM meanings s JOIN files f ON f.id = s.file_id
                 WHERE s.model = {model.slug} AND f.user_id = {user_id} AND f.deleted_at IS NULL
                   AND (EXISTS (SELECT 1 FROM file_borders b WHERE b.file_id = f.id AND b.folder_id = {folder_id})
                     OR EXISTS (SELECT 1 FROM message_files t JOIN messages m ON m.id = t.message_id JOIN chats c ON c.id = m.chat_id
                       WHERE t.file_id = f.id AND c.folder_id = {folder_id} AND c.deleted_at IS NULL))"
            )
            .select_as()
            .await?
        }
        Shelf::Folder(folder_id) => {
            db::query!(
                "SELECT s.message_id, s.file_id, s.part, s.vector FROM meanings s JOIN files f ON f.id = s.file_id
                   JOIN folder_files k ON k.file_id = f.id JOIN folders o ON o.id = k.folder_id
                 WHERE s.model = {model.slug} AND k.folder_id = {folder_id} AND o.user_id = {user_id} AND f.deleted_at IS NULL
                   AND ((f.user_id = {user_id} AND EXISTS (SELECT 1 FROM members w
                     WHERE w.workspace_id = f.workspace_id AND w.user_id = {user_id} AND w.disabled_at IS NULL)) OR EXISTS (
                     SELECT 1 FROM message_files mf JOIN messages m ON m.id = mf.message_id
                       JOIN chat_access a ON a.chat_id = m.chat_id WHERE mf.file_id = f.id AND a.user_id = {user_id}))"
            )
            .select_as()
            .await?
        }
    };

    // Only the files that came through the borders above are looked into.
    let named = match shelf {
        Shelf::Everything { .. } => Vec::new(),
        _ => with_words(&known, question, most).await?,
    };
    let mut ranked: Vec<(f32, Known)> = known
        .into_iter()
        .map(|text| (alike(&wanted, &text.vector), text))
        .collect();
    ranked.sort_by(|one, other| other.0.total_cmp(&one.0));
    let least = ranked.first().map_or(floor, |best| (best.0 - SPREAD).max(floor));

    let mut seen = HashSet::new();
    let mut near = Vec::new();
    for (alike, text) in ranked {
        if alike < least || near.len() == most {
            break;
        }
        // One place is enough from a message, but a long file may answer with several.
        if text.message_id.is_some() && !seen.insert(text.message_id) {
            continue;
        }
        near.push(text);
    }

    let (mut near, mut named) = (near.into_iter(), named.into_iter());
    let (mut taken, mut finds) = (HashSet::new(), Vec::new());
    loop {
        let pair = [near.next(), named.next()];
        if pair.iter().all(Option::is_none) {
            return Ok(finds);
        }
        for text in pair.into_iter().flatten() {
            if finds.len() < most && taken.insert((text.message_id, text.file_id, text.part)) {
                finds.push((text.part, open(&text).await?));
            }
        }
    }
}

/// Parts of these files with the very words of the question. A number, a name or a code has no meaning to be near to.
// shortcut: the texts are read whole, some milliseconds for a hundred files; build an index of words when it is felt.
async fn with_words(known: &[Known], question: &str, most: usize) -> laravel::Result<Vec<Known>> {
    let files: BTreeSet<i64> = known.iter().filter_map(|text| text.file_id).collect();
    let wanted = words(question);
    if files.is_empty() || wanted.is_empty() {
        return Ok(Vec::new());
    }
    let files = serde_json::to_string(&files)?;
    let texts: Vec<(i64, String)> = db::query!(
        "SELECT id, text FROM files WHERE id IN (SELECT value::bigint FROM json_array_elements_text({files}::json)) AND text IS NOT NULL"
    )
    .select_as()
    .await?;

    spawn_blocking(move || {
        let places: Vec<(i64, i64, HashSet<String>)> = texts
            .iter()
            .flat_map(|(id, text)| {
                parts(text)
                    .into_iter()
                    .zip(0..)
                    .map(|(piece, part)| (*id, part, words(&piece)))
            })
            .collect();
        let held: Vec<&HashSet<String>> = places.iter().map(|(_, _, words)| words).collect();

        best(&wanted, &held)
            .into_iter()
            .take(most)
            .map(|place| Known {
                message_id: None,
                file_id: Some(places[place].0),
                part: places[place].1,
                vector: Vec::new(),
            })
            .collect()
    })
    .await
    .map_err(Into::into)
}

/// The texts that hold at least half of what the wanted words weigh, the best first. A word weighs more the fewer texts have it.
fn best(wanted: &HashSet<String>, texts: &[&HashSet<String>]) -> Vec<usize> {
    let all = texts.len() as f32;
    let weights: Vec<(&String, f32)> = wanted
        .iter()
        .filter_map(|word| {
            let having = texts.iter().filter(|text| text.contains(word)).count();

            (having > 0).then(|| (word, (all / having as f32).ln_1p()))
        })
        .collect();
    let half = weights.iter().map(|(_, weight)| weight).sum::<f32>() / 2.0;
    let mut ranked: Vec<(f32, usize)> = texts
        .iter()
        .enumerate()
        .map(|(place, text)| {
            let weight = weights
                .iter()
                .filter(|(word, _)| text.contains(*word))
                .map(|(_, weight)| weight)
                .sum();

            (weight, place)
        })
        .filter(|(weight, _)| *weight > 0.0 && *weight >= half)
        .collect();
    ranked.sort_by(|one, other| other.0.total_cmp(&one.0));

    ranked.into_iter().map(|(_, place)| place).collect()
}

/// `KX-4410/b` is one word, and so are its parts.
fn words(text: &str) -> HashSet<String> {
    let text = text.to_lowercase();
    let whole = text
        .split(|sign: char| !(sign.is_alphanumeric() || "-/._".contains(sign)))
        .map(|word| word.trim_matches(|sign: char| !sign.is_alphanumeric()));
    let parts = text.split(|sign: char| !sign.is_alphanumeric());

    whole
        .chain(parts)
        .filter(|word| word.chars().count() >= SHORTEST_WORD || word.contains(|sign: char| sign.is_numeric()))
        .map(ToOwned::to_owned)
        .collect()
}

async fn open(place: &Known) -> laravel::Result<Find> {
    let (message_id, file_id) = (place.message_id, place.file_id);
    let mut found: Find = db::query!(
        "SELECT c.uid AS chat_uid, m.id AS message_id, NULL AS file_uid, c.title, m.content AS text, m.created_at AS updated_at
         FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = {message_id}
         UNION ALL
         SELECT NULL, NULL, f.uid, f.name, coalesce(f.text, ''), f.created_at FROM files f WHERE f.id = {file_id}"
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    found.text = parts(&found.text)
        .into_iter()
        .nth(usize::try_from(place.part).unwrap_or(0))
        .unwrap_or_default();

    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_texts_are_cut_between_sentences() {
        let text = "Цены держим. ".repeat(300);
        let parts = parts(&text);

        assert!(parts.len() > 2);
        assert!(
            parts
                .iter()
                .all(|part| part.ends_with("держим.") && part.chars().count() <= PART_CHARS)
        );
        assert_eq!(parts.join(" "), text.trim());
    }

    #[test]
    fn the_very_words_find_the_part_that_has_them() {
        let texts = [
            "The price of the cup KX-4410 is 12 zloty",
            "The price of the cup KX-4411 is 15 zloty",
            "Send letters to Ковальчук",
        ]
        .map(words);
        let texts: Vec<&HashSet<String>> = texts.iter().collect();
        let look = |question: &str| best(&words(question), &texts);

        assert_eq!(look("What is the price of kx-4411?"), [1]);
        assert_eq!(look("кто такой КОВАЛЬЧУК"), [2]);
        assert!(look("And what about delivery?").is_empty());
    }

    #[test]
    fn packed_vectors_keep_their_direction() {
        let one = pack(&[0.02, -0.01, 0.03]);

        assert!(alike(&one, &pack(&[0.2, -0.1, 0.3])) > 0.999);
        assert!(alike(&one, &pack(&[-0.02, 0.01, -0.03])) < -0.999);
    }
}
