use std::collections::{HashMap, HashSet};
use std::ops::RangeInclusive;
use std::time::Duration;

use laravel::http::client;
use laravel::validation::invalid;
use laravel::{crypt, db, lang};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::price_list::{self, PriceList, plain};
use crate::models::{ProviderKind, Purpose};
use crate::support::clock::now_ms;
use crate::support::price::Price;
use crate::support::turn;

#[derive(Debug, Serialize)]
pub struct CatalogModel {
    pub slug: String,
    pub name: String,
    pub context_tokens: Option<i64>,
    pub max_output_tokens: Option<i64>,
    pub price: Option<Price>,
    pub purpose: Purpose,
    pub sees_images: bool,
    pub uses_tools: bool,
    pub thinks: bool,
    pub unit_nano: Option<i64>,
    /// The lengths of video people may ask for, as a JSON list.
    #[serde(skip)]
    pub lengths: Option<String>,
    /// It does all that is asked of a model here, and its price is known in full.
    #[serde(skip)]
    pub fits: bool,
}

const LEAST_CONTEXT_TOKENS: i64 = 32_000;

impl CatalogModel {
    /// Whether the operator can open it with one press. The rest are variants and shortcuts of other models, free
    /// ones with their own limits, and those whose bill would be larger than we count.
    fn is_plain(&self) -> bool {
        let priced = match self.purpose {
            Purpose::Chat => {
                self.context_tokens.is_some_and(|tokens| tokens >= LEAST_CONTEXT_TOKENS)
                    && self
                        .price
                        .as_ref()
                        .is_some_and(|price| price.input_pico > 0 && price.output_pico > 0)
            }
            Purpose::Image | Purpose::Video | Purpose::Music | Purpose::Speech | Purpose::Transcription => {
                self.unit_nano.is_some()
            }
            Purpose::Embedding => false,
        };

        priced
            && self.fits
            && !self.slug.contains(':')
            && !["~", "openrouter/", "perplexity/"]
                .iter()
                .any(|start| self.slug.starts_with(start))
    }
}

// The provider sizes a picture in tokens; one of about a megapixel takes this many.
pub const PICTURE_TOKENS: f64 = 4175.0;
// Google counts its own tokens, and far fewer of them.
const GOOGLE_PICTURE_TOKENS: f64 = 1290.0;

pub async fn fetch(kind: ProviderKind, base_url: &str, key: Option<&str>) -> laravel::Result<Vec<CatalogModel>> {
    let listing = match kind {
        ProviderKind::Anthropic => get(&format!("{base_url}/models?limit=1000"), kind, key).await?,
        ProviderKind::Openrouter => {
            // The model list is public, so only this call proves the key works.
            get(&format!("{base_url}/key"), kind, key).await?;
            let mut listing = get(&format!("{base_url}/models?output_modalities=all"), kind, key).await?;
            for what in ["images", "videos"] {
                let details = get(&format!("{base_url}/{what}/models"), kind, key).await?;
                for detail in details["data"].as_array().into_iter().flatten() {
                    let known = listing["data"]
                        .as_array_mut()
                        .and_then(|models| models.iter_mut().find(|model| model["id"] == detail["id"]));
                    if let Some(model) = known {
                        model[what] = detail.clone();
                    }
                }
            }
            listing
        }
        _ => get(&format!("{base_url}/models"), kind, key).await?,
    };

    Ok(listing["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(read_model)
        .collect())
}

/// The models with their abilities and the prices of models.dev. What it does not know keeps the price of the provider.
pub async fn offers(kind: ProviderKind, base_url: &str, key: Option<&str>) -> laravel::Result<Vec<CatalogModel>> {
    let mut models = able(kind, base_url, key).await?;
    let prices = PriceList::of(kind).await;
    for model in &mut models {
        let Some(cost) = prices.cost(&model.slug) else { continue };
        let unit = price_list::unit(cost, model.purpose, picture_tokens(&model.slug));
        model.price = price_list::price(cost).or(model.price.take());
        model.unit_nano = unit.map(unit_nano).or(model.unit_nano);
    }

    Ok(models)
}

/// Makers do not publish the abilities of their models, so those are taken from the public list of the reseller.
async fn able(kind: ProviderKind, base_url: &str, key: Option<&str>) -> laravel::Result<Vec<CatalogModel>> {
    let mut models = fetch(kind, base_url, key).await?;
    if kind == ProviderKind::Deepseek {
        models.iter_mut().for_each(price_of_deepseek);
    }
    let Some(family) = kind.family() else {
        return Ok(models);
    };
    let listing = get(
        "https://openrouter.ai/api/v1/models?output_modalities=all",
        ProviderKind::Compatible,
        None,
    )
    .await?;
    let known: HashMap<String, CatalogModel> = listing["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(read_model)
        .filter(|model| !model.slug.contains(':'))
        .filter_map(|model| Some((plain(model.slug.strip_prefix(family)?), model)))
        .collect();

    Ok(models
        .into_iter()
        .map(|model| match known.get(&plain(&model.slug)) {
            Some(twin) => CatalogModel {
                slug: model.slug,
                name: twin.name.clone(),
                price: twin.price.clone(),
                context_tokens: model.context_tokens.or(twin.context_tokens),
                max_output_tokens: model.max_output_tokens.or(twin.max_output_tokens),
                lengths: twin.lengths.clone(),
                ..*twin
            },
            None => model,
        })
        .collect())
}

// Its abilities, and its prices of the busy hours for when models.dev is silent. Checked 2026-12-26.
// https://api-docs.deepseek.com/quick_start/pricing
fn price_of_deepseek(model: &mut CatalogModel) {
    let (input, output, cache_read, sees_images) = match model.slug.as_str() {
        "deepseek-flash" => (300_000, 1_200_000, 6_000, true),
        "deepseek-v4-pro" => (1_320_000, 3_960_000, 44_000, false),
        _ => return,
    };
    model.price = Some(Price {
        input_pico: input,
        output_pico: output,
        cache_read_pico: cache_read,
        cache_write_pico: input,
        long_after_tokens: None,
        long_multiplier: 1,
    });
    model.sees_images = sees_images;
    model.context_tokens = Some(1_000_000);
    model.max_output_tokens = Some(384_000);
}

pub fn hint(key: &str) -> &str {
    if key.len() >= 12 { &key[key.len() - 4..] } else { "" }
}

async fn get(url: &str, kind: ProviderKind, key: Option<&str>) -> laravel::Result<Value> {
    let mut request = client::get(url).total_timeout(Duration::from_secs(20));
    if let Some(key) = key {
        request = match kind {
            ProviderKind::Anthropic => request
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01"),
            _ => request.token(key),
        };
    }

    let status = match request.await {
        Ok(response) if response.successful() => {
            if let Ok(listing) = response.json::<Value>() {
                return Ok(listing);
            }
            404
        }
        Ok(response) => response.status().as_u16(),
        Err(error) => {
            tracing::warn!(%error, "provider check failed");
            0
        }
    };

    match status {
        401 | 403 => invalid!(key => "The provider rejected this key."),
        402 => invalid!(key => "The provider account has no credit."),
        404 => invalid!(base_url => "There is no model list at this address. It usually ends with /v1."),
        429 => invalid!(key => "The provider asks to wait. Try again in a minute."),
        _ => invalid!(key => "The provider does not respond. Check the address."),
    }
}

fn read_model(model: &Value) -> Option<CatalogModel> {
    let slug = model["id"].as_str()?.to_owned();
    let name = model["display_name"]
        .as_str()
        .or(model["name"].as_str())
        .unwrap_or(&slug);
    // OpenRouter puts the maker before the name.
    let name = name.split_once(": ").map_or(name, |(_, name)| name).to_owned();

    let purpose = purpose_of(model, &slug);
    let holds = |list: &Value, item: &str| {
        list.as_array()
            .is_none_or(|list| list.iter().any(|known| known == item))
    };

    Some(CatalogModel {
        purpose,
        sees_images: holds(&model["architecture"]["input_modalities"], "image"),
        uses_tools: holds(&model["supported_parameters"], "tools"),
        thinks: model["supported_parameters"].is_array() && holds(&model["supported_parameters"], "reasoning"),
        unit_nano: unit_price(model, purpose),
        context_tokens: model["max_input_tokens"].as_i64().or(model["context_length"].as_i64()),
        max_output_tokens: model["max_tokens"]
            .as_i64()
            .or(model["top_provider"]["max_completion_tokens"].as_i64()),
        price: listed_price(&model["pricing"]),
        lengths: lengths(model),
        fits: fits(model, purpose),
        name,
        slug,
    })
}

const SCENE_SECONDS: RangeInclusive<i64> = 4..=10;

/// Lengths of a scene the model can make, when it can make one of those that people order here.
fn lengths(model: &Value) -> Option<String> {
    let can: Vec<i64> = model["videos"]["supported_durations"]
        .as_array()?
        .iter()
        .filter_map(Value::as_i64)
        .filter(|seconds| SCENE_SECONDS.contains(seconds))
        .collect();

    (!can.is_empty()).then(|| json!(can).to_string())
}

/// Many models of pictures and videos only change what they are given, or know neither the sizes nor the lengths that
/// are asked for here.
fn fits(model: &Value, purpose: Purpose) -> bool {
    let has = |list: &Value, item: &str| {
        list.as_array()
            .is_some_and(|list| list.iter().any(|known| known == item))
    };
    let (picture, video) = (&model["images"]["supported_parameters"], &model["videos"]);

    match purpose {
        Purpose::Chat => only_tokens(model),
        Purpose::Image => {
            has(&picture["aspect_ratio"]["values"], "16:9") && picture["input_references"]["min"].as_i64() < Some(1)
        }
        Purpose::Video => {
            let needs = video["required_input_modalities"].as_array();

            lengths(model).is_some()
                && has(&video["supported_resolutions"], "720p")
                && has(&video["supported_frame_images"], "first_frame")
                && needs.is_none_or(|needs| needs.iter().all(|what| what == "text"))
        }
        // The others are paid by tokens, and nobody knows beforehand how many there will be.
        Purpose::Speech | Purpose::Transcription => dollars(&model["pricing"]["completion"]).is_none(),
        Purpose::Music => true,
        Purpose::Embedding => false,
    }
}

fn only_tokens(model: &Value) -> bool {
    let pricing = &model["pricing"];
    let thinks_dearer = dollars(&pricing["internal_reasoning"]) > dollars(&pricing["completion"]);
    let writes_only = model["architecture"]["output_modalities"]
        .as_array()
        .is_some_and(|gives| gives.iter().all(|what| what == "text"));

    writes_only && !thinks_dearer && request_price(model).is_none()
}

fn purpose_of(model: &Value, slug: &str) -> Purpose {
    let gives = |what: &str| {
        model["architecture"]["output_modalities"]
            .as_array()
            .is_some_and(|list| list.iter().any(|known| known == what))
    };

    if gives("image") || slug.contains("-image-") || slug.starts_with("dall-e") {
        Purpose::Image
    } else if gives("video") || slug.starts_with("sora") {
        Purpose::Video
    } else if gives("speech") || slug.contains("-tts") {
        Purpose::Speech
    } else if gives("transcription") || slug.contains("transcribe") || slug.starts_with("whisper") {
        Purpose::Transcription
    } else if gives("embeddings") || slug.contains("embedding") {
        Purpose::Embedding
    } else if gives("audio") && request_price(model).is_some() {
        Purpose::Music
    } else {
        Purpose::Chat
    }
}

fn dollars(value: &Value) -> Option<f64> {
    value.as_str()?.parse::<f64>().ok().filter(|price| *price > 0.0)
}

/// Models of music are paid by the song, and talking models that give sound are paid by tokens.
fn request_price(model: &Value) -> Option<f64> {
    dollars(&model["pricing"]["request"])
}

fn unit_price(model: &Value, purpose: Purpose) -> Option<i64> {
    let pricing = &model["pricing"];
    let price = match purpose {
        Purpose::Image => dollars(&pricing["image_output"])? * picture_tokens(model["id"].as_str()?),
        Purpose::Speech if dollars(&pricing["completion"]).is_none() => dollars(&pricing["prompt"])? * 1000.0,
        Purpose::Transcription if dollars(&pricing["completion"]).is_none() => {
            price_list::minute_of_sound(dollars(&pricing["prompt"])?)
        }
        Purpose::Video => second_of_video(&model["videos"]["pricing_skus"])?,
        Purpose::Music => request_price(model)?,
        _ => return None,
    };

    Some(unit_nano(price))
}

fn picture_tokens(slug: &str) -> f64 {
    if slug.starts_with("google/") {
        GOOGLE_PICTURE_TOKENS
    } else {
        PICTURE_TOKENS
    }
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a price of one unit is a few dollars at most"
)]
fn unit_nano(usd: f64) -> i64 {
    (usd * 1e9).round() as i64
}

// Every family names its price differently, so the most usual size is looked for first.
fn second_of_video(prices: &Value) -> Option<f64> {
    let prices = prices.as_object()?;
    let output = |name: &str| {
        !["input", "reference", "continuation", "minimum", "long", "4k"]
            .iter()
            .any(|word| name.contains(word))
    };
    let (name, value) = ["720p", "768p", "1080p", ""]
        .iter()
        .find_map(|size| prices.iter().find(|(name, _)| output(name) && name.contains(size)))?;
    let price: f64 = value.as_str()?.parse().ok()?;

    Some(if name.starts_with("video_tokens") {
        price * 1280.0 * 720.0 * 24.0 / 1024.0
    } else if name.starts_with("cents") {
        price / 100.0
    } else {
        price
    })
}

// OpenRouter sends dollars per token as decimal strings, with -1 for variable prices.
fn listed_price(pricing: &Value) -> Option<Price> {
    let pico = |name: &str| {
        let usd: f64 = pricing[name].as_str()?.parse().ok()?;

        (usd >= 0.0).then_some((usd * 1e12).round() as i64)
    };
    let input_pico = pico("prompt")?;
    let longer = &pricing["overrides"][0];
    let long_price: Option<f64> = longer["prompt"].as_str().and_then(|usd| usd.parse().ok());
    #[expect(clippy::cast_precision_loss, reason = "prices are far below 2^52 picodollars")]
    let multiplier = long_price
        .filter(|_| input_pico > 0)
        .map_or(1, |usd| (usd * 1e12 / input_pico as f64).ceil() as i64);

    Some(Price {
        input_pico,
        output_pico: pico("completion")?,
        cache_read_pico: pico("input_cache_read").unwrap_or(input_pico),
        cache_write_pico: pico("input_cache_write").unwrap_or(input_pico),
        long_after_tokens: longer["min_prompt_tokens"].as_i64().filter(|_| multiplier > 1),
        long_multiplier: multiplier.max(1),
    })
}

/// Asks every provider what it offers now and notes models that are gone, new prices and the money left.
pub async fn check_all() -> laravel::Result<()> {
    let providers: Vec<(i64, ProviderKind, String, Option<String>)> =
        db::query!("SELECT id, kind, base_url, key_cipher FROM providers WHERE deleted_at IS NULL")
            .select()
            .await?
            .iter()
            .map(|row| {
                Ok((
                    row.try_get("id")?,
                    row.try_get("kind")?,
                    row.try_get("base_url")?,
                    row.try_get("key_cipher")?,
                ))
            })
            .collect::<laravel::Result<_>>()?;

    for (id, kind, base_url, sealed) in providers {
        let key = sealed.as_deref().map(crypt::decrypt_string).transpose()?;
        let (found, now) = (offers(kind, &base_url, key.as_deref()).await, now_ms());
        let problem = found.is_err().then_some("silent");
        let (used, balance) = if kind == ProviderKind::Openrouter {
            purse(&base_url, key.as_deref()).await
        } else {
            (None, None)
        };
        db::query!(
            "UPDATE providers SET checked_at = {now}, problem = {problem}, balance_nano = {balance} WHERE id = {id}"
        )
        .update()
        .await?;
        if let Ok(found) = found {
            refresh(id, kind, &found, now).await?;
        }
        if let Some(used) = used {
            count(id, used).await?;
        }
    }

    Ok(())
}

pub async fn refresh(provider_id: i64, kind: ProviderKind, found: &[CatalogModel], now: i64) -> laravel::Result<()> {
    turn::write(async |_| {
        if kind == ProviderKind::Openrouter {
            offer(provider_id, found, now).await?;
        }
        let ours: Vec<(i64, String, bool)> = db::query!(
            "SELECT id, slug, featured FROM ai_models WHERE provider_id = {provider_id} AND deleted_at IS NULL"
        )
        .select()
        .await?
        .iter()
        .map(|row| Ok((row.try_get("id")?, row.try_get("slug")?, row.try_get("featured")?)))
        .collect::<laravel::Result<_>>()?;

        for (id, slug, featured) in ours {
            let offered = found
                .iter()
                .find(|model| model.slug == slug && (featured || kind != ProviderKind::Openrouter || model.is_plain()));
            let Some(model) = offered else {
                db::query!("UPDATE ai_models SET checked_at = {now}, problem = 'gone' WHERE id = {id}")
                    .update()
                    .await?;
                continue;
            };
            db::query!("UPDATE ai_models SET checked_at = {now}, problem = NULL WHERE id = {id}")
                .update()
                .await?;
            if kind != ProviderKind::Compatible {
                let CatalogModel {
                    purpose,
                    sees_images,
                    uses_tools,
                    thinks,
                    unit_nano,
                    lengths,
                    ..
                } = model;
                db::query!(
                    "UPDATE ai_models SET kind = {purpose}, sees_images = {sees_images}, uses_tools = {uses_tools},
                       thinks = {thinks}, unit_nano = {unit_nano}, lengths = {lengths} WHERE id = {id}"
                )
                .update()
                .await?;
                if let Some(price) = &model.price {
                    db::query!(
                        "UPDATE ai_models SET input_pico = {price.input_pico}, output_pico = {price.output_pico},
                           cache_read_pico = {price.cache_read_pico}, cache_write_pico = {price.cache_write_pico},
                           long_after_tokens = {price.long_after_tokens}, long_multiplier = {price.long_multiplier}
                         WHERE id = {id}"
                    )
                    .update()
                    .await?;
                }
            }
        }
        if kind != ProviderKind::Compatible {
            price_by_receipts(provider_id).await?;
        }

        Ok(())
    })
    .await
}

/// Lists tell the price of a picture in tokens and of its usual size only by the bill, so receipts know better.
async fn price_by_receipts(provider_id: i64) -> laravel::Result<()> {
    db::query!(
        "UPDATE ai_models SET unit_nano = coalesce((
           SELECT CASE WHEN count(*) >= 3 THEN sum(nano)::bigint * CASE ai_models.kind WHEN 'speech' THEN 1000 ELSE 1 END / sum(quantity)::bigint END
           FROM (SELECT e.amount_nano AS nano, e.quantity FROM usage_calls c JOIN usage_entries e ON e.call_id = c.id
             WHERE c.model_slug = ai_models.slug AND c.kind = ai_models.kind AND c.cost_source = 'provider'
               AND c.funding = 'platform_key' AND e.quantity > 0 ORDER BY c.id DESC LIMIT 20)), unit_nano)
         WHERE provider_id = {provider_id} AND kind IN ('image', 'video', 'speech', 'music') AND deleted_at IS NULL"
    )
    .update()
    .await?;

    Ok(())
}

/// Adds what the reseller has to the list of the operator, closed to people. One that was removed does not come back.
async fn offer(provider_id: i64, found: &[CatalogModel], now: i64) -> laravel::Result<()> {
    let known: HashSet<String> = db::query!("SELECT slug FROM ai_models WHERE provider_id = {provider_id}")
        .select()
        .await?
        .iter()
        .map(|row| row.try_get("slug"))
        .collect::<Result<_, _>>()?;

    for model in found
        .iter()
        .filter(|model| model.is_plain() && !known.contains(&model.slug))
    {
        let Some(price) = &model.price else { continue };
        let CatalogModel {
            slug,
            name,
            context_tokens,
            max_output_tokens,
            purpose,
            sees_images,
            uses_tools,
            thinks,
            unit_nano,
            lengths,
            ..
        } = model;
        db::query!(
            "INSERT INTO ai_models (provider_id, slug, name, input_pico, output_pico, cache_read_pico, cache_write_pico,
               long_after_tokens, long_multiplier, context_tokens, max_output_tokens, kind, sees_images, uses_tools, thinks,
               unit_nano, lengths, featured, created_at)
             VALUES ({provider_id}, {slug}, {name}, {price.input_pico}, {price.output_pico}, {price.cache_read_pico},
               {price.cache_write_pico}, {price.long_after_tokens}, {price.long_multiplier}, {context_tokens},
               {max_output_tokens}, {purpose}, {sees_images}, {uses_tools}, {thinks}, {unit_nano}, {lengths}, false, {now})"
        )
        .insert()
        .await?;
    }

    Ok(())
}

/// Notes what the key has spent by the count of the provider. A smaller number than before is a count begun anew.
async fn count(provider_id: i64, used_nano: i64) -> laravel::Result<()> {
    let now = now_ms();
    db::query!("DELETE FROM provider_counts WHERE provider_id = {provider_id} AND used_nano > {used_nano}")
        .delete()
        .await?;
    db::query!(
        "INSERT INTO provider_counts (provider_id, counted_at, used_nano) VALUES ({provider_id}, {now}, {used_nano})
         ON CONFLICT (provider_id, counted_at) DO UPDATE SET used_nano = excluded.used_nano"
    )
    .insert()
    .await?;

    Ok(())
}

/// What the key has spent and what it can still spend: a key may have a limit lower than the money on the account.
async fn purse(base_url: &str, key: Option<&str>) -> (Option<i64>, Option<i64>) {
    let ask = async |path: &str| {
        get(&format!("{base_url}/{path}"), ProviderKind::Openrouter, key)
            .await
            .map_or(Value::Null, |mut answer| answer["data"].take())
    };
    let (about, account) = (ask("key").await, ask("credits").await);

    (nano(&about["usage"]), left(&about, &account))
}

fn left(about: &Value, account: &Value) -> Option<i64> {
    let on_account = nano(&account["total_credits"])
        .zip(nano(&account["total_usage"]))
        .map(|(paid, spent)| paid - spent);

    [on_account, nano(&about["limit_remaining"])]
        .into_iter()
        .flatten()
        .min()
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "nobody keeps billions of dollars on an account"
)]
fn nano(value: &Value) -> Option<i64> {
    value.as_f64().map(|dollars| (dollars * 1e9) as i64)
}

pub fn clean_url(kind: ProviderKind, raw: Option<&str>) -> laravel::Result<String> {
    if let Some(url) = kind.default_url() {
        return Ok(url.to_owned());
    }

    let url = raw.unwrap_or_default().trim().trim_end_matches('/');
    if !url.starts_with("https://") && !url.starts_with("http://") || url.contains(['?', '#', '@', ' ']) {
        invalid!(base_url => "Check the server address.");
    }

    Ok(url.to_owned())
}

pub fn clean_key(kind: ProviderKind, raw: Option<&str>) -> laravel::Result<Option<String>> {
    let key = raw.unwrap_or_default().trim();
    if key.is_empty() && kind != ProviderKind::Compatible {
        invalid!(key => "Paste the key.");
    }
    if !key.is_ascii() || key.contains(char::is_whitespace) {
        invalid!(key => "The key has extra characters. Copy it again.");
    }

    Ok((!key.is_empty()).then(|| key.to_owned()))
}

pub fn default_name(kind: ProviderKind) -> String {
    match kind {
        ProviderKind::Compatible => lang::get!("Custom server").to_string(),
        _ => kind.label().to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn listed_prices_become_picodollars() {
        let price = listed_price(&json!({ "prompt": "0.000004", "completion": "0.00002" })).unwrap();

        assert_eq!(
            (price.input_pico, price.output_pico, price.cache_read_pico),
            (4_000_000, 20_000_000, 4_000_000)
        );
        assert!(listed_price(&json!({ "prompt": "-1", "completion": "-1" })).is_none());

        let long = json!({ "prompt": "0.0000001", "completion": "0.0000005",
            "overrides": [{ "min_prompt_tokens": 100_000, "prompt": "0.0000005" }] });
        let price = listed_price(&long).unwrap();
        assert_eq!((price.long_after_tokens, price.long_multiplier), (Some(100_000), 5));
    }

    #[test]
    fn a_limit_of_the_key_counts_as_the_money_left() {
        let account = json!({ "total_credits": 20.0, "total_usage": 12.5 });

        assert_eq!(left(&json!({ "limit_remaining": 0.5 }), &account), Some(500_000_000));
        assert_eq!(left(&json!({ "limit_remaining": null }), &account), Some(7_500_000_000));
        assert_eq!(
            left(&json!({ "limit_remaining": 3.0 }), &Value::Null),
            Some(3_000_000_000)
        );
        assert_eq!(left(&Value::Null, &Value::Null), None);
    }

    #[test]
    fn models_are_told_apart_by_what_they_give() {
        let read = |gives: &str, pricing: Value, skus: Value| {
            let model = json!({ "id": "a/b", "architecture": { "input_modalities": ["text"], "output_modalities": [gives] },
                "supported_parameters": [], "pricing": pricing, "videos": { "pricing_skus": skus } });
            let model = read_model(&model).unwrap();

            (model.purpose, model.unit_nano, model.sees_images || model.uses_tools)
        };

        assert_eq!(
            read(
                "image",
                json!({ "image_output": "0.00000239520958083832" }),
                json!(null)
            ),
            (Purpose::Image, Some(10_000_000), false)
        );
        assert_eq!(
            read(
                "video",
                json!({}),
                json!({ "cents_per_second_output_720p": "15", "cents_per_second_output_4k": "41" })
            ),
            (Purpose::Video, Some(150_000_000), false)
        );
        assert_eq!(
            read("transcription", json!({ "prompt": "0.0000611111111111" }), json!(null)),
            (Purpose::Transcription, Some(3_666_667), false)
        );
        assert_eq!(
            read("transcription", json!({ "prompt": "0.36" }), json!(null)).1,
            Some(6_000_000)
        );
        assert_eq!(
            read(
                "transcription",
                json!({ "prompt": "0.0000025", "completion": "0.00001" }),
                json!(null)
            )
            .1,
            None
        );
        assert_eq!(
            read("audio", json!({ "prompt": "0", "request": "0.1" }), json!(null)),
            (Purpose::Music, Some(100_000_000), false)
        );
        assert_eq!(
            read("audio", json!({ "prompt": "0.0000025" }), json!(null)).0,
            Purpose::Chat
        );
    }

    #[test]
    fn only_models_with_a_plain_price_are_offered() {
        let opens = |slug: &str, gives: Value, context: i64, more: Value| {
            let mut pricing = json!({ "prompt": "0.000001", "completion": "0.000005", "web_search": "0.01" });
            pricing
                .as_object_mut()
                .unwrap()
                .extend(more.as_object().unwrap().clone());
            read_model(&json!({ "id": slug, "context_length": context, "pricing": pricing,
                "architecture": { "input_modalities": ["text"], "output_modalities": gives } }))
            .unwrap()
            .is_plain()
        };
        let text = || json!(["text"]);

        assert!(opens(
            "a/b",
            text(),
            32_000,
            json!({ "internal_reasoning": "0.000005" })
        ));
        assert!(!opens("a/b", text(), 8_000, json!({})));
        assert!(!opens("a/b", json!(["text", "audio"]), 32_000, json!({})));
        assert!(!opens(
            "a/b",
            text(),
            32_000,
            json!({ "prompt": "0", "completion": "0" })
        ));
        assert!(!opens("a/b", text(), 32_000, json!({ "request": "0.005" })));
        assert!(!opens(
            "a/b",
            text(),
            32_000,
            json!({ "internal_reasoning": "0.00002" })
        ));
        for slug in ["a/b:free", "~a/b-latest", "openrouter/auto", "perplexity/sonar"] {
            assert!(!opens(slug, text(), 32_000, json!({})), "{slug}");
        }
    }
}
