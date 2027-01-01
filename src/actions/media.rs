use std::error::Error;
use std::fmt::{self, Display, Formatter};
use std::path::Path;
use std::time::Duration;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::ai::{self, Attachment, ProviderTarget, Usage};
use laravel::config::ai::{OpenAi, Xai};
use laravel::errors::Status;
use laravel::http::client::{self, PendingRequest};
use laravel::lang;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::catalog;
use crate::actions::charges::{self, Work};
use crate::actions::choices;
use crate::actions::files::{self, FileKind, Origin, StoredFile};
use crate::actions::own_keys;
use crate::actions::photos::Place;
use crate::actions::plans;
use crate::models::{AiModel, Job, ProviderKind};

// A search costs about 7.5 million. A research sends several at once, and a trial must have room for all of them.
const SEARCH_HOLD_NANO: i64 = 10_000_000;
pub const SHAPES: [&str; 7] = ["1:1", "4:5", "3:4", "2:3", "3:2", "16:9", "9:16"];
const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
/// The room a picture, a recording or a song needs before it is paid for, as nobody knows its size before.
pub const MADE_BYTES: i64 = 20 * 1024 * 1024;

pub struct Picture<'a> {
    pub prompt: &'a str,
    pub shape: Option<&'a str>,
    /// Pictures to change or to take the look from.
    pub from: Vec<StoredFile>,
    /// The place to change. Everything else comes back from the first picture.
    pub place: Option<Place>,
    /// What people see instead of the prompt.
    pub label: Option<String>,
}

/// People read `shown`, the operator reads what the provider said.
#[derive(Debug, Status)]
#[status(422)]
pub struct Refused {
    shown: String,
    pub reason: String,
    cost: Option<i64>,
}

impl Display for Refused {
    fn fmt(&self, form: &mut Formatter<'_>) -> fmt::Result {
        form.write_str(&self.shown)
    }
}

impl Error for Refused {}

/// What the provider said, or the error itself when it was not the provider.
pub fn reason_of(error: &laravel::Error) -> String {
    let reason = error
        .downcast_ref::<Refused>()
        .map_or_else(|| error.to_string(), |refused| refused.reason.clone());

    reason.chars().take(300).collect()
}

/// What the provider billed for a work that did not come out.
pub fn cost_of(error: &laravel::Error) -> Option<i64> {
    error.downcast_ref::<Refused>()?.cost
}

pub struct SearchResult {
    pub url: String,
    pub title: String,
    pub text: String,
}

pub fn nano(usage: &Value) -> Option<i64> {
    let dollars = usage["cost"].as_f64()?;

    // The provider sends dollars as a float; rounding up keeps paid work from looking free.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a single call costs far less than i64::MAX nano-dollars"
    )]
    Some((dollars * 1e9).ceil() as i64)
}

pub async fn call(model: &AiModel, path: &str, body: &Value, wait: Duration) -> laravel::Result<Value> {
    answer_of(model, path, body, wait)
        .await?
        .json()
        .map_err(|error| silent(model, &error))
}

/// What people read when the connection broke or the answer makes no sense.
pub fn silent(model: &AiModel, error: &dyn Display) -> laravel::Error {
    tracing::warn!(%error, model = model.slug, "a media model gave no answer");

    Refused {
        shown: lang::get!("The model does not respond. Try again or choose another one.").to_string(),
        reason: error.to_string(),
        cost: None,
    }
    .into()
}

pub async fn answer_of(model: &AiModel, path: &str, body: &Value, wait: Duration) -> laravel::Result<client::Response> {
    answered(model, request(model, path, wait)?.json(body)).await
}

pub fn request(model: &AiModel, path: &str, wait: Duration) -> laravel::Result<PendingRequest> {
    Ok(client::post(format!("{}{path}", model.base_url))
        .token(model.key()?.unwrap_or_default())
        .timeout(wait))
}

/// Every paid request goes through here, because a provider may also send an error with the status of a success.
pub async fn answered(model: &AiModel, request: PendingRequest) -> laravel::Result<client::Response> {
    let response = request.await.map_err(|error| silent(model, &error))?;
    let is_json = response
        .header("content-type")
        .is_some_and(|kind| kind.contains("json"));
    let answer: Value = if is_json || !response.successful() {
        response.json().unwrap_or_default()
    } else {
        Value::Null
    };
    let (fault, cost) = (fault_in(&answer), nano(&answer["usage"]));
    if !response.successful() {
        return Err(refused(model, u64::from(response.status().as_u16()), fault, cost));
    }
    if !fault.is_null() {
        return Err(refused(model, fault["code"].as_u64().unwrap_or(502), fault, cost));
    }

    Ok(response)
}

fn fault_in(answer: &Value) -> &Value {
    match &answer["error"] {
        Value::Null => &answer["choices"][0]["error"],
        fault => fault,
    }
}

pub fn refused(model: &AiModel, status: u64, fault: &Value, cost: Option<i64>) -> laravel::Error {
    let message = fault["message"]
        .as_str()
        .or(fault.as_str())
        .unwrap_or_default()
        .to_owned();
    // The reseller keeps the words of the maker apart from its own.
    let reason = match fault["metadata"]["raw"].as_str() {
        Some(raw) => format!("{message}: {raw}"),
        None if message.is_empty() => format!("HTTP {status}"),
        None => message.clone(),
    };
    tracing::warn!(status, reason, model = model.slug, "media request failed");
    // A 4xx explains what is wrong with the request, so the person or the model can change it.
    let shown = if matches!(status, 400 | 413 | 422) && !message.is_empty() {
        message
    } else {
        lang::get!("The model does not respond. Try again or choose another one.").to_string()
    };

    Refused { shown, reason, cost }.into()
}

pub async fn data_url(file: &StoredFile) -> laravel::Result<String> {
    let bytes = files::bytes(file).await?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        laravel::abort!(422, "{}", lang::get!("The picture is larger than 20 MB."));
    }

    Ok(format!("data:{};base64,{}", file.mime, BASE64_STANDARD.encode(bytes)))
}

pub struct Drawn {
    pub bytes: Vec<u8>,
    pub cost: Option<i64>,
}

/// The reseller has its own request for pictures, the makers are asked through the framework.
pub async fn ask_for_picture(model: &AiModel, picture: &Picture<'_>) -> laravel::Result<Drawn> {
    let shape = picture.shape.filter(|shape| SHAPES.contains(shape));
    let place = picture.place.as_ref().map(|place| place.shown.as_slice());
    let from = picture.from.iter().filter(|file| file.kind == FileKind::Image).take(8);

    let key = model.key()?.unwrap_or_default();
    let maker: ProviderTarget = match model.kind {
        ProviderKind::Openai => OpenAi::with_api_key(key).into(),
        ProviderKind::Xai => Xai::with_api_key(key).into(),
        _ => {
            let mut body = json!({ "model": model.slug, "prompt": picture.prompt, "n": 1 });
            if let Some(shape) = shape {
                body["aspect_ratio"] = json!(shape);
            }
            let mut references = Vec::new();
            for file in from {
                references.push(json!({ "type": "image_url", "image_url": { "url": data_url(file).await? } }));
            }
            if let Some(shown) = place {
                let url = format!("data:image/jpeg;base64,{}", BASE64_STANDARD.encode(shown));
                references.push(json!({ "type": "image_url", "image_url": { "url": url } }));
            }
            if !references.is_empty() {
                body["input_references"] = json!(references);
            }
            let answer = call(model, "/images", &body, Duration::from_secs(300)).await?;
            let bytes = answer["data"][0]["b64_json"]
                .as_str()
                .and_then(|data| BASE64_STANDARD.decode(data).ok());

            return Ok(Drawn {
                bytes: bytes.unwrap_or_default(),
                cost: nano(&answer["usage"]),
            });
        }
    };

    let mut request = ai::image(picture.prompt)
        .provider(maker)
        .model(model.slug.as_str())
        .timeout(300.seconds())
        .attachments(
            from.map(|file| {
                Attachment::from_storage(file.path())
                    .content_type(&file.mime)
                    .name(&file.name)
            })
            .chain(place.map(|shown| Attachment::from_bytes(shown, "image/jpeg").name("place.jpg"))),
        );
    if let Some(shape) = shape {
        request = request.size(shape);
    }
    let answer = request.await.map_err(|error| silent(model, &error))?;
    let tokens = answer.usage.image_output_tokens.unwrap_or(0).cast_signed();

    Ok(Drawn {
        bytes: answer.bytes().to_vec(),
        cost: model
            .unit_nano
            .filter(|_| tokens > 0)
            .map(|unit| unit.saturating_mul(tokens) / catalog::PICTURE_TOKENS as i64),
    })
}

pub async fn draw(work: &Work<'_>, model: &AiModel, picture: Picture<'_>) -> laravel::Result<StoredFile> {
    plans::check_space(work.user.id, MADE_BYTES).await?;
    let model = &own_keys::prefer(work.user.id, model.clone()).await?;
    let hold = charges::hold(work, model, model.unit_nano.unwrap_or(100_000_000)).await?;
    let Drawn { bytes, cost } = match ask_for_picture(model, &picture).await {
        Ok(drawn) => drawn,
        Err(error) => {
            hold.failed("error", "image", cost_of(&error)).await?;
            return Err(error);
        }
    };
    if bytes.is_empty() {
        hold.failed("refused", "image", cost).await?;
        laravel::abort!(422, "{}", lang::get!("The model returned nothing."));
    }
    hold.paid("image", 1, cost).await?;

    let bytes = match picture.place {
        Some(place) => place.put_back(bytes).await?,
        None => bytes,
    };
    let bytes = files::lighten(bytes).await?;

    let mime = match image::guess_format(&bytes) {
        Ok(image::ImageFormat::Jpeg) => ("image/jpeg", "jpg"),
        Ok(image::ImageFormat::WebP) => ("image/webp", "webp"),
        Ok(image::ImageFormat::Png) => ("image/png", "png"),
        _ => ("application/octet-stream", "bin"),
    };
    let label = picture.label.as_deref().unwrap_or(picture.prompt);
    let stem = match picture.from.first() {
        Some(source) if picture.label.is_some() => Path::new(&source.name)
            .file_stem()
            .map_or(label.into(), |stem| stem.to_string_lossy()),
        _ => label.into(),
    };
    let short: String = stem.chars().take(60).collect();
    let name = format!("{}.{}", short.replace(['/', '\\', '\n'], " ").trim(), mime.1);

    files::store(
        work.user,
        work.seat,
        &name,
        Some(mime.0),
        bytes,
        Origin {
            chat_id: work.chat_id,
            parent_id: picture.from.first().map(|file| file.id),
            prompt: Some(label.to_owned()),
            model_name: Some(model.name.clone()),
            paid: true,
            edited: !picture.from.is_empty(),
            ..Default::default()
        },
    )
    .await
}

const SONG_WAIT: Duration = Duration::from_secs(5 * 60);

/// Makes a song by its description. Gives the sound with its type.
pub async fn compose(work: &Work<'_>, about: &str) -> laravel::Result<(Vec<u8>, &'static str)> {
    plans::check_space(work.user.id, MADE_BYTES).await?;
    let model = &own_keys::prefer(work.user.id, choices::model(work.user.id, Job::Music).await?).await?;
    let hold = charges::hold(work, model, model.unit_nano.unwrap_or(100_000_000)).await?;
    let song = match ask_for_song(model, about).await {
        Ok(song) => song,
        Err(error) => {
            hold.failed("error", "song", cost_of(&error)).await?;

            return Err(error);
        }
    };
    if song.sound.is_empty() {
        hold.failed("refused", "song", song.cost).await?;
        tracing::warn!(model = model.slug, "a song did not come");
        laravel::abort!(422, "The model made no music. It said: {}", song.words);
    }
    hold.paid("song", 1, song.cost).await?;
    let mime = song.mime();

    Ok((song.sound, mime))
}

pub async fn ask_for_song(model: &AiModel, about: &str) -> laravel::Result<Song> {
    // Sound comes only in a stream, and nobody can listen to half of a file.
    let body = json!({
        "model": model.slug,
        "messages": [{ "role": "user", "content": about }],
        "modalities": ["text", "audio"],
        "audio": { "format": "mp3" },
        "stream": true,
        "usage": { "include": true },
    });
    let stream = answer_of(model, "/chat/completions", &body, SONG_WAIT).await?;

    let song = Song::read(&stream.text());

    match &song.fault {
        Some(fault) => Err(refused(model, 502, fault, song.cost)),
        None => Ok(song),
    }
}

#[derive(Default)]
pub struct Song {
    pub sound: Vec<u8>,
    pub words: String,
    pub cost: Option<i64>,
    fault: Option<Value>,
}

impl Song {
    pub fn mime(&self) -> &'static str {
        if self.sound.starts_with(b"RIFF") {
            "audio/wav"
        } else if self.sound.starts_with(b"OggS") {
            "audio/ogg"
        } else {
            "audio/mpeg"
        }
    }

    fn read(stream: &str) -> Self {
        let mut song = Self::default();
        let pieces = stream
            .lines()
            .filter_map(|line| line.strip_prefix("data:"))
            .filter_map(|line| serde_json::from_str::<Value>(line.trim()).ok());
        let mut encoded = String::new();
        for piece in pieces {
            let fault = fault_in(&piece);
            // The price of a broken song may still come, so the stream is read to its end.
            if !fault.is_null() {
                song.fault = Some(fault.clone());
            }
            let delta = &piece["choices"][0]["delta"];
            // Some models cut one base64 text anywhere, others encode every piece on its own and end it with a mark.
            encoded.push_str(delta["audio"]["data"].as_str().unwrap_or_default());
            if encoded.ends_with('=') {
                song.sound
                    .extend(BASE64_STANDARD.decode(encoded.split_off(0)).unwrap_or_default());
            }
            song.words.push_str(delta["content"].as_str().unwrap_or_default());
            song.cost = nano(&piece["usage"]).or(song.cost);
        }
        song.sound.extend(BASE64_STANDARD.decode(encoded).unwrap_or_default());

        song
    }
}

pub async fn ask_for_words(model: &AiModel, question: &str, most: u32) -> laravel::Result<(String, Option<i64>)> {
    let body = json!({
        "model": model.slug,
        "messages": [{ "role": "user", "content": question }],
        "max_tokens": most,
        "usage": { "include": true },
    });
    let answer = call(model, "/chat/completions", &body, Duration::from_secs(120)).await?;
    let message = &answer["choices"][0]["message"];
    let words = message["content"].as_str().unwrap_or_default();
    let usage = &answer["usage"];
    let by_tokens = usage["prompt_tokens"]
        .as_u64()
        .zip(usage["completion_tokens"].as_u64())
        .map(|(input_tokens, output_tokens)| {
            model.price().cost_nano(&Usage {
                input_tokens,
                output_tokens,
                ..Usage::default()
            })
        });

    let cost = nano(usage).or(by_tokens);
    if words.is_empty() && message["refusal"].is_string() {
        return Err(refused(model, 502, &message["refusal"], cost));
    }

    Ok((words.to_owned(), cost))
}

pub async fn search(work: &Work<'_>, query: &str) -> laravel::Result<Vec<SearchResult>> {
    let model = AiModel::for_job(Job::Search).await?;
    // Only the reseller has the search plugin, so a key of the maker cannot pay for it.
    let own = own_keys::prefer(work.user.id, model.clone()).await?;
    let model = if own.kind == ProviderKind::Openrouter {
        own
    } else {
        model
    };
    let hold = charges::hold(work, &model, SEARCH_HOLD_NANO).await?;
    match ask_for_pages(&model, query).await {
        Ok((pages, cost)) => {
            hold.paid("web_search", 1, cost).await?;

            Ok(pages)
        }
        Err(error) => {
            hold.failed("error", "web_search", cost_of(&error)).await?;

            Err(error)
        }
    }
}

/// The answer itself is not needed: the plugin puts the pages it found into the annotations.
pub async fn ask_for_pages(model: &AiModel, query: &str) -> laravel::Result<(Vec<SearchResult>, Option<i64>)> {
    let body = json!({
        "model": model.slug,
        "messages": [{ "role": "user", "content": query }],
        "max_tokens": 16,
        "plugins": [{ "id": "web", "engine": "exa", "max_results": 6 }],
        "usage": { "include": true },
    });
    let answer = call(model, "/chat/completions", &body, Duration::from_secs(60)).await?;
    let message = &answer["choices"][0]["message"];
    let pages: Vec<SearchResult> = message["annotations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|note| {
            let page = &note["url_citation"];

            Some(SearchResult {
                url: page["url"].as_str()?.to_owned(),
                title: page["title"].as_str().unwrap_or_default().to_owned(),
                text: page["content"].as_str().unwrap_or_default().to_owned(),
            })
        })
        .collect();
    let cost = nano(&answer["usage"]);
    if pages.is_empty() && message["refusal"].is_string() {
        return Err(refused(model, 502, &message["refusal"], cost));
    }

    Ok((pages, cost))
}
