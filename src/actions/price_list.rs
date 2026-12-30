use std::time::Duration;

use laravel::http::client;
use serde_json::Value;

use crate::models::{ProviderKind, Purpose};
use crate::support::price::Price;

/// What models.dev knows about the prices of one provider.
pub struct PriceList {
    kind: ProviderKind,
    models: Value,
}

impl PriceList {
    /// Empty when the site is silent: then the prices of the provider itself stay.
    pub async fn of(kind: ProviderKind) -> Self {
        Self {
            kind,
            models: ask(kind).await.unwrap_or_default(),
        }
    }

    pub fn cost(&self, slug: &str) -> Option<&Value> {
        let models = self.models.as_object()?;
        let model = models.get(slug).or_else(|| {
            // Makers add dates to names, the reseller tells such models apart.
            (self.kind != ProviderKind::Openrouter)
                .then(|| models.iter().find(|(known, _)| plain(known) == plain(slug)))
                .flatten()
                .map(|(_, model)| model)
        })?;

        model.get("cost")
    }
}

async fn ask(kind: ProviderKind) -> Option<Value> {
    let provider = match kind {
        ProviderKind::Openrouter => "openrouter",
        ProviderKind::Openai => "openai",
        ProviderKind::Anthropic => "anthropic",
        ProviderKind::Deepseek => "deepseek",
        ProviderKind::Xai => "xai",
        ProviderKind::Compatible => return None,
    };
    let answer = client::get(format!(
        "https://models.dev/experimental/v2.0/providers/{provider}.json"
    ))
    .total_timeout(Duration::from_secs(20))
    .await;

    match answer {
        Ok(response) if response.successful() => response.json::<Value>().ok()?.get_mut("models").map(Value::take),
        Ok(response) => {
            tracing::warn!(provider, status = response.status().as_u16(), "no price list");
            None
        }
        Err(error) => {
            tracing::warn!(provider, %error, "no price list");
            None
        }
    }
}

/// One spelling for `claude-opus-5.6`, `claude-opus-5-6` and `claude-opus-5-6-20261221`.
pub fn plain(slug: &str) -> String {
    let slug = slug.replace('.', "-");
    let digits = |text: &str| text.chars().all(|sign| sign.is_ascii_digit());
    if let Some((name, date)) = slug.rsplit_once('-')
        && date.len() == 8
        && digits(date)
    {
        return name.to_owned();
    }
    if let Some((at, date)) = slug.len().checked_sub(11).and_then(|at| Some((at, slug.get(at..)?)))
        && date.starts_with("-20")
        && date.split('-').skip(1).all(digits)
        && date.matches('-').count() == 3
    {
        return slug[..at].to_owned();
    }

    slug
}

/// Some charge more in their busy hours. The dearest hour counts, so that the bill is never below the cost.
pub fn price(cost: &Value) -> Option<Price> {
    let (input, output) = (&cost["text"]["input"], &cost["text"]["output"]);
    let busy = items(&cost["multipliers"])
        .filter(|multiplier| multiplier["when"].to_string().contains("utc_hours"))
        .filter_map(|multiplier| multiplier["factor"].as_f64())
        .fold(1.0, f64::max);
    let dearest = |side: &Value, path: &str| {
        std::iter::once(side)
            .chain(items(&side["overrides"]).filter(|other| other["when"]["context"].is_null()))
            .filter_map(|at| shortest(at.pointer(path)?))
            .reduce(f64::max)
            .map(|usd| pico(usd * busy))
    };

    let input_pico = dearest(input, "/price")?;
    let longer = items(&input["overrides"]).find(|other| other["when"]["context"]["gt"].is_i64());
    #[expect(clippy::cast_precision_loss, reason = "prices are far below 2^52 picodollars")]
    #[expect(clippy::cast_possible_truncation, reason = "a long request costs a few times more")]
    let multiplier = longer
        .and_then(|longer| longer["price"].as_f64())
        .filter(|_| input_pico > 0)
        .map_or(1, |usd| (pico(usd * busy) as f64 / input_pico as f64).ceil() as i64);

    Some(Price {
        input_pico,
        output_pico: dearest(output, "/price").unwrap_or(0),
        cache_read_pico: dearest(input, "/cache/read").unwrap_or(input_pico),
        cache_write_pico: dearest(input, "/cache/write").unwrap_or(input_pico),
        long_after_tokens: longer
            .and_then(|longer| longer["when"]["context"]["gt"].as_i64())
            .filter(|_| multiplier > 1),
        long_multiplier: multiplier.max(1),
    })
}

/// Dollars for one picture, a second of video, a thousand signs read aloud or a minute of listening.
pub fn unit(cost: &Value, purpose: Purpose, picture_tokens: f64) -> Option<f64> {
    let (picture, video) = (&cost["image"]["output"], &cost["video"]["output"]);
    let (words, sound) = (&cost["text"]["input"], &cost["audio"]["input"]);
    let usd = |side: &Value| side["price"].as_f64().filter(|usd| *usd > 0.0);

    match (purpose, unit_of(purpose, cost)) {
        (Purpose::Image, Some("image" | "megapixel")) => usual(picture, "1K", false),
        (Purpose::Image, None) => Some(usd(picture)? * picture_tokens / 1e6),
        (Purpose::Video, Some("second")) => usual(video, "720p", true),
        (Purpose::Video, None) => Some(usual(video, "720p", true)? * 1280.0 * 720.0 * 24.0 / 1024.0 / 1e6),
        (Purpose::Speech, Some("character")) => Some(usd(words)? / 1e3),
        (Purpose::Transcription, Some("second")) => usd(sound).map(minute_of_sound),
        (Purpose::Transcription, Some("minute")) => usd(sound),
        _ => None,
    }
}

/// Some lists call the price of an hour a price of a second. No second of listening costs a cent.
pub fn minute_of_sound(usd: f64) -> f64 {
    if usd < 0.01 { usd * 60.0 } else { usd / 60.0 }
}

fn unit_of(purpose: Purpose, cost: &Value) -> Option<&str> {
    let side = match purpose {
        Purpose::Image => &cost["image"]["output"],
        Purpose::Video => &cost["video"]["output"],
        Purpose::Speech => &cost["text"]["input"],
        _ => &cost["audio"]["input"],
    };

    side["unit"].as_str()
}

/// The price of the size that is ordered here. When it also depends on a quality nobody has named, the dearest counts.
fn usual(side: &Value, size: &str, any_quality: bool) -> Option<f64> {
    let ordered = |other: &&Value| {
        other["when"].as_object().is_some_and(|when| {
            when.contains_key("resolution")
                && when.iter().all(|(what, is)| match what.as_str() {
                    "resolution" => is["equals"] == size,
                    "generate_audio" => is["equals"] == true,
                    "quality" => any_quality,
                    _ => false,
                })
        })
    };

    items(&side["overrides"])
        .filter(ordered)
        .filter_map(|other| other["price"].as_f64())
        .reduce(f64::max)
        .or_else(|| side["price"].as_f64())
        .filter(|usd| *usd > 0.0)
}

/// Keeping a request for longer has a price of its own, and nothing here asks for that.
fn shortest(price: &Value) -> Option<f64> {
    match price {
        Value::Object(terms) => terms.values().filter_map(Value::as_f64).reduce(f64::min),
        _ => price.as_f64(),
    }
}

fn items(list: &Value) -> impl Iterator<Item = &Value> {
    list.as_array().into_iter().flatten()
}

/// Dollars for a million tokens become picodollars for one.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a million tokens cost hundreds of dollars at most"
)]
fn pico(usd: f64) -> i64 {
    (usd * 1e6).round() as i64
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn makers_and_the_reseller_spell_a_model_differently() {
        assert_eq!(plain("claude-opus-5.6"), plain("claude-opus-5-6-20261221"));
        assert_eq!(plain("gpt-5.5"), plain("gpt-5.5-2026-04-23"));
        assert_ne!(plain("gpt-5.4"), plain("gpt-5.4-mini"));
    }

    #[test]
    fn the_dearest_hour_and_the_long_request_count() {
        let hours = json!({ "utc_days": { "in": ["mon"] }, "any": [{ "all": [{ "utc_hours": { "gte": "01:00" } }] }] });
        let deepseek = price(&json!({
            "text": { "input": { "price": 0.15, "cache": { "read": 0.003 } }, "output": { "price": 0.6 } },
            "multipliers": [{ "when": hours, "factor": 2 }, { "when": { "batch": { "equals": true } }, "factor": { "text": 0.5 } }],
        }))
        .unwrap();
        assert_eq!(
            (
                deepseek.input_pico,
                deepseek.output_pico,
                deepseek.cache_read_pico,
                deepseek.cache_write_pico
            ),
            (300_000, 1_200_000, 6_000, 300_000)
        );

        let by_day = json!({ "all": [{ "utc_hours": { "gte": "01:00" } }] });
        let minimax = price(&json!({ "text": {
            "input": { "price": 0.075, "overrides": [{ "when": by_day, "price": 0.15 }] },
            "output": { "price": 0.3, "overrides": [{ "when": by_day, "price": 0.6 }] },
        } }))
        .unwrap();
        assert_eq!((minimax.input_pico, minimax.output_pico), (150_000, 600_000));

        let long = price(&json!({ "text": {
            "input": { "price": 0.1, "cache": { "write": { "5m": 0.125, "1h": 0.2 } }, "overrides": [{ "when": { "context": { "gt": 100_000 } }, "price": 0.5 }] },
            "output": { "price": 0.5 },
        } }))
        .unwrap();
        assert_eq!(
            (
                long.input_pico,
                long.cache_write_pico,
                long.long_after_tokens,
                long.long_multiplier
            ),
            (100_000, 125_000, Some(100_000), 5)
        );
        assert!(price(&json!({ "image": { "output": { "price": 30 } } })).is_none());
    }

    #[test]
    fn media_cost_what_the_ordered_size_costs() {
        let when = |size: &str, more: Value| {
            let mut when = json!({ "resolution": { "equals": size } });
            when.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            when
        };
        let sizes = json!([{ "when": when("1K", json!({})), "price": 0.009 }, { "when": when("1K", json!({ "quality": { "equals": "high" } })), "price": 0.2 }]);
        let picture = json!({ "image": { "output": { "unit": "image", "price": 0.008, "overrides": sizes } } });
        assert_eq!(unit(&picture, Purpose::Image, 1000.0), Some(0.009));
        let tokens = json!({ "image": { "output": { "price": 30 } } });
        assert_eq!(unit(&tokens, Purpose::Image, 1000.0), Some(0.03));

        let scenes = json!([
            { "when": when("4K", json!({})), "price": 0.9 },
            { "when": when("720p", json!({ "generate_audio": { "equals": true } })), "price": 0.05 },
            { "when": when("720p", json!({ "generate_audio": { "equals": false } })), "price": 0.03 },
            { "when": when("720p", json!({ "input_video": { "equals": true } })), "price": 0.2 },
        ]);
        let video = json!({ "video": { "output": { "unit": "second", "price": 0.08, "overrides": scenes } } });
        assert_eq!(unit(&video, Purpose::Video, 0.0), Some(0.05));

        let voice = json!({ "text": { "input": { "unit": "character", "price": 15 } } });
        assert_eq!(unit(&voice, Purpose::Speech, 0.0), Some(0.015));
        let hour = json!({ "audio": { "input": { "unit": "second", "price": 0.36 } } });
        assert_eq!(unit(&hour, Purpose::Transcription, 0.0), Some(0.006));
        assert_eq!(
            unit(&json!({ "text": { "input": { "price": 0 } } }), Purpose::Music, 0.0),
            None
        );
    }
}
