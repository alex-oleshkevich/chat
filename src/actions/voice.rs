use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::ai::{self, Attachment};
use laravel::http::client;
use laravel::prelude::*;
use laravel::{db, lang, task};
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde_json::{Value, json};

use crate::actions::charges::{self, Hold, Work};
use crate::actions::{choices, media, own_keys};
use crate::models::{AiModel, Job, ProviderKind, Purpose};

/// What a minute of quiet, well packed speech weighs.
const MINUTE_BYTES: usize = 240_000;
const PART_CHARS: usize = 700;
/// The first part is short, so that the voice begins soon.
const FIRST_CHARS: usize = 160;
const FAIR_UNIT_NANO: i64 = 20_000_000;

/// Whether people can speak to the chat and listen to it.
pub async fn abilities() -> laravel::Result<Value> {
    let made_for: Vec<Purpose> =
        db::query!("SELECT DISTINCT purpose FROM available_models WHERE purpose IN ('speech', 'transcription')")
            .select_as()
            .await?;

    Ok(json!({
        "hears": made_for.contains(&Purpose::Transcription),
        "speaks": made_for.contains(&Purpose::Speech),
    }))
}

async fn model_for(work: &Work<'_>, job: Job) -> laravel::Result<AiModel> {
    own_keys::prefer(work.user.id, choices::model(work.user.id, job).await?).await
}

pub async fn hear(work: &Work<'_>, mime: &str, bytes: Vec<u8>) -> laravel::Result<String> {
    let model = model_for(work, Job::Transcription).await?;
    let minutes = i64::try_from(bytes.len() / MINUTE_BYTES + 1).unwrap_or(i64::MAX);
    let most = model.unit_nano.unwrap_or(FAIR_UNIT_NANO).saturating_mul(minutes);
    let hold = charges::hold(work, &model, most).await?;

    match transcribe(&model, mime, bytes).await {
        Ok((text, cost)) => {
            hold.paid("minutes", minutes, cost).await?;

            Ok(text.trim().to_owned())
        }
        Err(error) => {
            hold.free("error").await?;

            Err(error)
        }
    }
}

async fn transcribe(model: &AiModel, mime: &str, bytes: Vec<u8>) -> laravel::Result<(String, Option<i64>)> {
    let (format, mime) = match mime.split(';').next().unwrap_or_default() {
        "audio/mp4" | "audio/x-m4a" => ("m4a", "audio/mp4"),
        "audio/mpeg" => ("mp3", "audio/mpeg"),
        "audio/ogg" => ("ogg", "audio/ogg"),
        "audio/wav" | "audio/x-wav" => ("wav", "audio/wav"),
        _ => ("webm", "audio/webm"),
    };
    if model.kind != ProviderKind::Openrouter {
        let transcript = ai::transcribe(Attachment::from_bytes(bytes, mime).name(format!("voice.{format}")))
            .provider(model.target()?)
            .model(model.slug.as_str())
            .timeout(60.seconds())
            .await
            .map_err(|error| media::silent(model, &error))?;

        return Ok((transcript.text, None));
    }
    let body = json!({
        "model": model.slug,
        "input_audio": { "data": BASE64_STANDARD.encode(bytes), "format": format },
    });
    let answer = media::call(model, "/audio/transcriptions", &body, Duration::from_secs(60)).await?;

    Ok((
        answer["text"].as_str().unwrap_or_default().to_owned(),
        media::nano(&answer["usage"]),
    ))
}

/// Reads one piece of text aloud. Gives the sound as an address the browser can play.
pub async fn speak(work: &Work<'_>, text: &str) -> laravel::Result<String> {
    let (sound, mime) = sound(work, text).await?;

    Ok(format!("data:{mime};base64,{}", BASE64_STANDARD.encode(sound)))
}

pub async fn sound(work: &Work<'_>, text: &str) -> laravel::Result<(Vec<u8>, &'static str)> {
    let model = model_for(work, Job::Speech).await?;
    let letters = i64::try_from(text.chars().count()).unwrap_or(i64::MAX);
    let most = model.unit_nano.unwrap_or(0).max(FAIR_UNIT_NANO) * letters / 1000;
    let (voice, format) = manner(&model).await?;
    let hold = charges::hold(work, &model, most).await?;

    let response = client::post(format!("{}/audio/speech", model.base_url))
        .token(model.key()?.unwrap_or_default())
        .timeout(90.seconds())
        .json(json!({ "model": model.slug, "input": text, "voice": voice, "response_format": format }))
        .ensure_successful()
        .await;
    let response = match response {
        Ok(response) => response,
        Err(error) => {
            hold.free("error").await?;
            tracing::warn!(%error, model = model.slug, "text was not read aloud");
            laravel::abort!(
                422,
                "{}",
                lang::get!("The model does not respond. Try again or choose another one.")
            );
        }
    };
    let request_id = response.header("x-generation-id").map(ToOwned::to_owned);
    let sound = response.bytes().to_vec();
    // The price is known only a moment later, and the person should not wait for it.
    task::background(async move { settle(hold, &model, request_id, letters).await })?;

    Ok((sound, if format == "mp3" { "audio/mpeg" } else { "audio/wav" }))
}

async fn settle(hold: Hold, model: &AiModel, request_id: Option<String>, letters: i64) -> laravel::Result<()> {
    let mut cost = None;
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
            cost = media::nano(&json!({ "cost": answer["data"]["total_cost"] }));
            if cost.is_some() {
                break;
            }
        }
    }
    hold.paid("letters", letters, cost).await?;

    Ok(())
}

/// The voice and the format of sound. Every model has its own list of voices and refuses the others.
async fn manner(model: &AiModel) -> laravel::Result<(String, &'static str)> {
    static KNOWN: LazyLock<Mutex<HashMap<String, (String, &'static str)>>> = LazyLock::new(Mutex::default);
    if model.kind != ProviderKind::Openrouter {
        return Ok(("alloy".to_owned(), "mp3"));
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
    let voice = can["voice"]["values"][0].as_str().unwrap_or("alloy").to_owned();
    let mp3 = can["response_format"]["values"]
        .as_array()
        .is_none_or(|formats| formats.iter().any(|format| format == "mp3"));
    let manner = (voice, if mp3 { "mp3" } else { "wav" });
    KNOWN.lock().unwrap().insert(model.slug.clone(), manner.clone());

    Ok(manner)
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
