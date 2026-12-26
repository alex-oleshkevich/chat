use std::time::Duration;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::http::client;
use laravel::lang;
use serde_json::{Value, json};

use crate::actions::charges::{self, Work};
use crate::actions::files::{self, FileKind, Origin, StoredFile};
use crate::models::{AiModel, Job};

pub const SHAPES: [&str; 7] = ["1:1", "4:5", "3:4", "2:3", "3:2", "16:9", "9:16"];
const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;

pub struct Picture<'a> {
    pub prompt: &'a str,
    pub shape: Option<&'a str>,
    /// Pictures to change or to take the look from.
    pub from: Vec<StoredFile>,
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

async fn call(model: &AiModel, path: &str, body: &Value, wait: Duration) -> laravel::Result<Value> {
    let response = client::post(format!("{}{path}", model.base_url))
        .token(model.key()?.unwrap_or_default())
        .total_timeout(wait)
        .json(body)
        .await?;
    if !response.successful() {
        let status = response.status().as_u16();
        let reason: Value = response.json().unwrap_or_default();
        let reason = reason["error"]["message"].as_str().unwrap_or_default().to_owned();
        tracing::warn!(status, reason, model = model.slug, "media request failed");
        // A 4xx explains what is wrong with the request, so the person or the model can change it.
        if matches!(status, 400 | 413 | 422) && !reason.is_empty() {
            laravel::abort!(422, "{reason}");
        }
        laravel::abort!(
            422,
            "{}",
            lang::get!("The model does not respond. Try again or choose another one.")
        );
    }

    Ok(response.json()?)
}

async fn data_url(file: &StoredFile) -> laravel::Result<String> {
    let bytes = files::bytes(file).await?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        laravel::abort!(422, "{}", lang::get!("The picture is larger than 20 MB."));
    }

    Ok(format!("data:{};base64,{}", file.mime, BASE64_STANDARD.encode(bytes)))
}

pub async fn draw(work: &Work<'_>, model: &AiModel, picture: Picture<'_>) -> laravel::Result<StoredFile> {
    let mut body = json!({ "model": model.slug, "prompt": picture.prompt, "n": 1 });
    if let Some(shape) = picture.shape.filter(|shape| SHAPES.contains(shape)) {
        body["aspect_ratio"] = json!(shape);
    }
    let mut references = Vec::new();
    for file in picture.from.iter().filter(|file| file.kind == FileKind::Image).take(8) {
        references.push(json!({ "type": "image_url", "image_url": { "url": data_url(file).await? } }));
    }
    if !references.is_empty() {
        body["input_references"] = json!(references);
    }

    let hold = charges::hold(work, model, model.unit_nano.unwrap_or(100_000_000)).await?;
    let answer = match call(model, "/images", &body, Duration::from_secs(300)).await {
        Ok(answer) => answer,
        Err(error) => {
            hold.free("error").await?;
            return Err(error);
        }
    };
    let bytes = answer["data"][0]["b64_json"]
        .as_str()
        .and_then(|data| BASE64_STANDARD.decode(data).ok());
    hold.paid("image", 1, nano(&answer["usage"])).await?;
    let Some(bytes) = bytes else {
        laravel::abort!(422, "{}", lang::get!("The model returned nothing."));
    };

    let mime = match image::guess_format(&bytes) {
        Ok(image::ImageFormat::Jpeg) => ("image/jpeg", "jpg"),
        Ok(image::ImageFormat::WebP) => ("image/webp", "webp"),
        Ok(image::ImageFormat::Png) => ("image/png", "png"),
        _ => ("application/octet-stream", "bin"),
    };
    let short: String = picture.prompt.chars().take(60).collect();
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
            prompt: Some(picture.prompt.to_owned()),
            model_name: Some(model.name.clone()),
            edited: !picture.from.is_empty(),
        },
    )
    .await
}

/// The answer itself is not needed: the plugin puts the pages it found into the annotations.
pub async fn search(work: &Work<'_>, query: &str) -> laravel::Result<Vec<SearchResult>> {
    let model = AiModel::for_job(Job::Search).await?;
    let body = json!({
        "model": model.slug,
        "messages": [{ "role": "user", "content": query }],
        "max_tokens": 16,
        "plugins": [{ "id": "web", "engine": "exa", "max_results": 6 }],
        "usage": { "include": true },
    });

    let hold = charges::hold(work, &model, 40_000_000).await?;
    let answer = match call(&model, "/chat/completions", &body, Duration::from_secs(60)).await {
        Ok(answer) => answer,
        Err(error) => {
            hold.free("error").await?;
            return Err(error);
        }
    };
    hold.paid("web_search", 1, nano(&answer["usage"])).await?;

    Ok(answer["choices"][0]["message"]["annotations"]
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
        .collect())
}
