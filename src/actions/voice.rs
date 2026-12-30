use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::http::client::{self, Attachment};
use laravel::prelude::*;
use laravel::{db, storage, str, task};
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::charges::{self, Hold, Work};
use crate::actions::media::Refused;
use crate::actions::{choices, media, own_keys};
use crate::models::{AiModel, Job, ProviderKind, Purpose};
use crate::support::clock::{DAY_MS, now_ms};

/// What a minute of quiet, well packed speech weighs.
const MINUTE_BYTES: usize = 240_000;
const PART_CHARS: usize = 700;
/// The first part is short, so that the voice begins soon.
const FIRST_CHARS: usize = 160;
const FAIR_UNIT_NANO: i64 = 20_000_000;
/// The outcome of a recording that was not understood begins so, and the words of the provider follow.
pub const FAILED: &str = "error: ";

/// Whether people can speak to the chat and listen to it.
pub async fn abilities() -> laravel::Result<Value> {
    let made_for: Vec<Purpose> = db::query!(
        "SELECT DISTINCT purpose FROM available_models WHERE purpose IN ('speech', 'transcription') AND featured"
    )
    .select_as()
    .await?;

    Ok(json!({
        "hears": made_for.contains(&Purpose::Transcription),
        "speaks": made_for.contains(&Purpose::Speech),
    }))
}

async fn model_for(user_id: i64, job: Job) -> laravel::Result<AiModel> {
    own_keys::prefer(user_id, choices::model(user_id, job).await?).await
}

pub async fn hear(work: &Work<'_>, mime: &str, bytes: Vec<u8>) -> laravel::Result<String> {
    let model = model_for(work.user.id, Job::Transcription).await?;
    let error = match hear_with(&model, work, mime, bytes.clone()).await {
        Err(error) if error.is::<Refused>() => error,
        heard => return heard,
    };
    let Some(spare) = model.stand_in(Job::Transcription).await? else {
        return Err(error);
    };
    let spare = own_keys::prefer(work.user.id, spare).await?;
    if spare.funding() != model.funding() {
        return Err(error);
    }

    hear_with(&spare, work, mime, bytes).await
}

async fn hear_with(model: &AiModel, work: &Work<'_>, mime: &str, bytes: Vec<u8>) -> laravel::Result<String> {
    let minutes = minutes_of(&bytes);
    let hold = charges::hold(work, model, price_of_listening(model, &bytes)).await?;

    match transcribe(model, mime, bytes).await {
        Ok((text, cost)) => {
            hold.paid("minutes", minutes, cost).await?;

            Ok(text.trim().to_owned())
        }
        Err(error) => {
            let outcome = format!("{FAILED}{}", media::reason_of(&error));
            hold.failed(&outcome, "minutes", media::cost_of(&error)).await?;

            Err(error)
        }
    }
}

fn minutes_of(bytes: &[u8]) -> i64 {
    i64::try_from(bytes.len() / MINUTE_BYTES + 1).unwrap_or(i64::MAX)
}

pub fn price_of_listening(model: &AiModel, bytes: &[u8]) -> i64 {
    model
        .unit_nano
        .unwrap_or(FAIR_UNIT_NANO)
        .saturating_mul(minutes_of(bytes))
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    reason = "a recording costs a few dollars at most"
)]
fn price_of_seconds(minute_nano: i64, seconds: f64) -> i64 {
    (minute_nano as f64 * seconds / 60.0).ceil() as i64
}

pub async fn transcribe(model: &AiModel, mime: &str, bytes: Vec<u8>) -> laravel::Result<(String, Option<i64>)> {
    let (format, mime) = match mime.split(';').next().unwrap_or_default() {
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" | "video/mp4" => ("m4a", "audio/mp4"),
        "audio/mpeg" => ("mp3", "audio/mpeg"),
        "audio/ogg" => ("ogg", "audio/ogg"),
        "audio/wav" | "audio/x-wav" => ("wav", "audio/wav"),
        "audio/flac" | "audio/x-flac" => ("flac", "audio/flac"),
        _ => ("webm", "audio/webm"),
    };
    let request = media::request(model, "/audio/transcriptions", Duration::from_secs(60))?;
    let request = if model.kind == ProviderKind::Openrouter {
        request.json(json!({
            "model": model.slug,
            "input_audio": { "data": BASE64_STANDARD.encode(bytes), "format": format },
        }))
    } else {
        request
            .attach(
                "file",
                Attachment::from_data(bytes, format!("voice.{format}")).mime(mime),
            )
            .form([("model", model.slug.as_str()), ("response_format", "json")])
    };
    let answer: Value = media::answered(model, request)
        .await?
        .json()
        .map_err(|error| media::silent(model, &error))?;
    let usage = &answer["usage"];
    // Silence is an empty text and not a missing one.
    let Some(text) = answer["text"].as_str() else {
        let fault = json!("no text in the answer");

        return Err(media::refused(model, 502, &fault, media::nano(usage)));
    };
    let by_length = usage["seconds"]
        .as_f64()
        .or(answer["duration"].as_f64())
        .zip(model.unit_nano)
        .map(|(seconds, minute)| price_of_seconds(minute, seconds));

    Ok((text.to_owned(), media::nano(usage).or(by_length)))
}

/// How long the sound of an answer is kept, so that hearing it again is free.
const KEPT_MS: i64 = 30 * DAY_MS;
const MOST_BYTES: u64 = 20 * 1024 * 1024;

/// Reads one part of an answer aloud. Gives the sound as an address the browser can play.
pub async fn speak(work: &Work<'_>, message_id: i64, part: usize, text: &str) -> laravel::Result<String> {
    let model = model_for(work.user.id, Job::Speech).await?;
    let manner = manner(work.user.id, &model).await?;
    let part = i64::try_from(part)?;
    let known = db::query!(
        "SELECT uid, mime FROM speeches
         WHERE message_id = {message_id} AND part = {part} AND model_id = {model.id} AND voice = {manner.voice}"
    )
    .select_one()
    .await?;
    if let Some(row) = known {
        let (uid, mime): (String, String) = (row.try_get("uid")?, row.try_get("mime")?);
        if let Ok(sound) = storage::get_with_limit(&path(&uid), MOST_BYTES).await {
            return Ok(playable(&sound, &mime));
        }
    }

    let (sound, mime) = say(work, &model, &manner, text).await?;
    let (uid, now) = (str::ulid().to_string().to_lowercase(), now_ms());
    // The one that is there has lost its sound, or somebody asked for the same part at the same moment. Its address stays,
    // so that no sound is left without a row.
    let uid: String = db::query!(
        "INSERT INTO speeches (uid, message_id, part, model_id, voice, mime, created_at)
         VALUES ({uid}, {message_id}, {part}, {model.id}, {manner.voice}, {mime}, {now})
         ON CONFLICT (message_id, part, model_id, voice) DO UPDATE SET mime = excluded.mime, created_at = excluded.created_at
         RETURNING uid"
    )
    .scalar()
    .await?
    .or_abort(500)?;
    storage::put(&path(&uid), sound.clone()).await?;

    Ok(playable(&sound, mime))
}

fn path(uid: &str) -> String {
    format!("speech/{}/{uid}", &uid[uid.len() - 2..])
}

pub fn playable(sound: &[u8], mime: &str) -> String {
    format!("data:{mime};base64,{}", BASE64_STANDARD.encode(sound))
}

/// Forgets old sounds and those of answers that are gone.
pub async fn forget_old() -> laravel::Result<()> {
    let before = now_ms() - KEPT_MS;

    for row in db::query!("SELECT id, uid FROM speeches WHERE message_id IS NULL OR created_at < {before}")
        .select()
        .await?
    {
        let (id, uid): (i64, String) = (row.try_get("id")?, row.try_get("uid")?);
        storage::delete(&path(&uid)).await?;
        db::query!("DELETE FROM speeches WHERE id = {id}").delete().await?;
    }

    Ok(())
}

pub async fn sound(work: &Work<'_>, text: &str) -> laravel::Result<(Vec<u8>, &'static str)> {
    let model = model_for(work.user.id, Job::Speech).await?;
    let manner = manner(work.user.id, &model).await?;

    say(work, &model, &manner, text).await
}

async fn say(
    work: &Work<'_>,
    model: &AiModel,
    manner: &Manner,
    text: &str,
) -> laravel::Result<(Vec<u8>, &'static str)> {
    let letters = i64::try_from(text.chars().count()).unwrap_or(i64::MAX);
    let hold = charges::hold(work, model, price_of_reading(model, text)).await?;

    let Said {
        sound,
        mime,
        request_id,
    } = match pronounce(model, manner, text).await {
        Ok(said) => said,
        Err(error) => {
            hold.failed("error", "letters", media::cost_of(&error)).await?;

            return Err(error);
        }
    };
    // The price is known only a moment later, and the person should not wait for it.
    let model = model.clone();
    task::background(async move { settle(hold, &model, request_id, letters).await })?;

    Ok((sound, mime))
}

pub fn price_of_reading(model: &AiModel, text: &str) -> i64 {
    let letters = i64::try_from(text.chars().count()).unwrap_or(i64::MAX);

    model.unit_nano.unwrap_or(FAIR_UNIT_NANO).saturating_mul(letters) / 1000
}

pub struct Said {
    pub sound: Vec<u8>,
    pub mime: &'static str,
    pub request_id: Option<String>,
}

pub async fn pronounce(model: &AiModel, manner: &Manner, text: &str) -> laravel::Result<Said> {
    let Manner { voice, format } = manner;
    let body = json!({ "model": model.slug, "input": text, "voice": voice, "response_format": format });
    let response = media::answer_of(model, "/audio/speech", &body, Duration::from_secs(90)).await?;

    Ok(Said {
        request_id: response.header("x-generation-id").map(ToOwned::to_owned),
        sound: response.bytes().to_vec(),
        mime: if *format == "mp3" { "audio/mpeg" } else { "audio/wav" },
    })
}

async fn settle(hold: Hold, model: &AiModel, request_id: Option<String>, letters: i64) -> laravel::Result<()> {
    let cost = bill(model, request_id).await?;
    hold.paid("letters", letters, cost).await?;

    Ok(())
}

pub async fn bill(model: &AiModel, request_id: Option<String>) -> laravel::Result<Option<i64>> {
    if model.kind == ProviderKind::Openrouter
        && let Some(id) = request_id
    {
        for wait in [1, 3, 9] {
            tokio::time::sleep(Duration::from_secs(wait)).await;
            let answer = client::get(format!("{}/generation", model.base_url))
                .query([("id", &id)])
                .token(model.key()?.unwrap_or_default())
                .total_timeout(15.seconds())
                .await;
            // Without the real price the money set aside is the price.
            let answer: Value = answer.ok().and_then(|answer| answer.json().ok()).unwrap_or_default();
            let cost = media::nano(&json!({ "cost": answer["data"]["total_cost"] }));
            if cost.is_some() {
                return Ok(cost);
            }
        }
    }

    Ok(None)
}

pub struct Manner {
    voice: String,
    format: &'static str,
}

/// How the model reads for those who chose no voice.
pub async fn usual_manner(model: &AiModel) -> laravel::Result<Manner> {
    let known = voices_of(model).await?;

    Ok(Manner {
        voice: known.names[0].clone(),
        format: known.format,
    })
}

/// The voice of this person and the format of sound.
async fn manner(user_id: i64, model: &AiModel) -> laravel::Result<Manner> {
    let known = voices_of(model).await?;
    let voice = match chosen_voice(user_id, model.id).await? {
        Some(voice) if known.names.contains(&voice) => voice,
        _ => known.names[0].clone(),
    };

    Ok(Manner {
        voice,
        format: known.format,
    })
}

async fn chosen_voice(user_id: i64, model_id: i64) -> laravel::Result<Option<String>> {
    db::query!("SELECT voice FROM voice_choices WHERE user_id = {user_id} AND model_id = {model_id}")
        .scalar()
        .await
}

/// The voices of the model that reads aloud for this person, and the one they hear now.
#[derive(Serialize)]
pub struct Voices {
    names: Vec<String>,
    now: String,
}

pub async fn voices(user_id: i64) -> laravel::Result<Voices> {
    let model = model_for(user_id, Job::Speech).await?;
    let now = manner(user_id, &model).await?.voice;

    Ok(Voices {
        names: voices_of(&model).await?.names,
        now,
    })
}

pub async fn choose_voice(user_id: i64, voice: &str) -> laravel::Result<()> {
    let model = model_for(user_id, Job::Speech).await?;
    laravel::abort_unless(voices_of(&model).await?.names.iter().any(|name| name == voice), 422)?;
    db::query!(
        "INSERT INTO voice_choices (user_id, model_id, voice) VALUES ({user_id}, {model.id}, {voice})
         ON CONFLICT (user_id, model_id) DO UPDATE SET voice = excluded.voice"
    )
    .insert()
    .await?;

    Ok(())
}

#[derive(Clone)]
struct KnownVoices {
    /// Never empty, the first one speaks until the person chooses.
    names: Vec<String>,
    format: &'static str,
}

const OPENAI_VOICES: [&str; 9] = [
    "alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer",
];

/// Every model has its own list of voices and refuses the others.
async fn voices_of(model: &AiModel) -> laravel::Result<KnownVoices> {
    static KNOWN: LazyLock<Mutex<HashMap<String, KnownVoices>>> = LazyLock::new(Mutex::default);
    if model.kind != ProviderKind::Openrouter {
        // Only the first one is sure to be known by a server that just speaks the same language.
        let most = if model.kind == ProviderKind::Openai { 9 } else { 1 };

        return Ok(KnownVoices {
            names: OPENAI_VOICES[..most].iter().map(ToString::to_string).collect(),
            format: "mp3",
        });
    }
    if let Some(known) = KNOWN.lock().unwrap().get(&model.slug) {
        return Ok(known.clone());
    }

    let about: Value = client::get(format!("{}/audio/speech/models/{}", model.base_url, model.slug))
        .total_timeout(15.seconds())
        .ensure_successful()
        .await?
        .json()?;
    let can = &about["output_modalities"][0]["supported_parameters"];
    let mut names: Vec<String> = can["voice"]["values"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|name| name.as_str().map(ToOwned::to_owned))
        .collect();
    if names.is_empty() {
        names.push("alloy".to_owned());
    }
    let mp3 = can["response_format"]["values"]
        .as_array()
        .is_none_or(|formats| formats.iter().any(|format| format == "mp3"));
    let known = KnownVoices {
        names,
        format: if mp3 { "mp3" } else { "wav" },
    };
    KNOWN.lock().unwrap().insert(model.slug.clone(), known.clone());

    Ok(known)
}

/// What is worth hearing in an answer, cut into parts so that the first one sounds soon.
pub fn parts(markdown: &str) -> Vec<String> {
    let mut blocks = vec![String::new()];
    let mut silent = 0_u32;
    for event in Parser::new_ext(markdown, Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH) {
        match event {
            Event::Start(Tag::CodeBlock(_)) => silent += 1,
            Event::End(TagEnd::CodeBlock) => silent -= 1,
            Event::Text(text) | Event::Code(text) if silent == 0 => blocks.last_mut().unwrap().push_str(&text),
            Event::SoftBreak | Event::HardBreak => blocks.last_mut().unwrap().push(' '),
            Event::End(TagEnd::TableCell) => blocks.last_mut().unwrap().push_str(", "),
            Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::TableRow | TagEnd::TableHead,
            ) => {
                blocks.push(String::new());
            }
            _ => {}
        }
    }

    let mut parts: Vec<String> = Vec::new();
    for sentence in blocks.iter().flat_map(|block| sentences(&without_sources(block))) {
        let most = if parts.len() == 1 { FIRST_CHARS } else { PART_CHARS };
        match parts.last_mut() {
            Some(part) if part.chars().count() + sentence.chars().count() < most => {
                part.push(' ');
                part.push_str(&sentence);
            }
            _ => parts.push(sentence),
        }
    }

    parts
}

/// The numbers of sources, like [1], mean nothing to the ear.
fn without_sources(block: &str) -> String {
    let mut text = String::with_capacity(block.len());
    let mut rest = block;
    while let Some((before, after)) = rest.split_once('[') {
        text.push_str(before);
        rest = match after.split_once(']') {
            Some((number, tail)) if number.parse::<u16>().is_ok() => tail,
            _ => {
                text.push('[');
                after
            }
        };
    }
    text.push_str(rest);

    text
}

fn sentences(block: &str) -> Vec<String> {
    let mut found = vec![String::new()];
    for word in block.split_whitespace() {
        let last = found.last_mut().unwrap();
        if !last.is_empty() {
            last.push(' ');
        }
        last.push_str(word);
        if word.ends_with(['.', '!', '?', '…', ':']) || last.chars().count() > PART_CHARS {
            found.push(String::new());
        }
    }
    found.retain(|sentence| !sentence.is_empty());

    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_is_not_read_and_long_answers_come_in_parts() {
        let markdown = format!(
            "# Plan\n\nBuy **bread** [2].\n\n```\nlet x = 1;\n```\n\n{}",
            "Go on now. ".repeat(100)
        );
        let parts = parts(&markdown);

        assert!(parts[0].starts_with("Plan Buy bread . Go on now."));
        assert!(parts.len() > 1 && parts.iter().all(|part| part.chars().count() <= PART_CHARS + 20));
        assert!(!parts.concat().contains("let x"));
    }
}
