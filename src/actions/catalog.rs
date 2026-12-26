use std::time::Duration;

use laravel::http::client;
use laravel::lang;
use laravel::validation::invalid;
use serde::Serialize;
use serde_json::Value;

use crate::models::ProviderKind;
use crate::support::price::Price;

#[derive(Debug, Serialize)]
pub struct CatalogModel {
    pub slug: String,
    pub name: String,
    pub context_tokens: Option<i64>,
    pub max_output_tokens: Option<i64>,
    pub price: Option<Price>,
}

pub async fn fetch(kind: ProviderKind, base_url: &str, key: Option<&str>) -> laravel::Result<Vec<CatalogModel>> {
    let listing = match kind {
        ProviderKind::Anthropic => get(&format!("{base_url}/models?limit=1000"), kind, key).await?,
        ProviderKind::Openrouter => {
            // The model list is public, so only this call proves the key works.
            get(&format!("{base_url}/key"), kind, key).await?;
            get(&format!("{base_url}/models"), kind, key).await?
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
        .unwrap_or(&slug)
        .to_owned();

    Some(CatalogModel {
        context_tokens: model["max_input_tokens"].as_i64().or(model["context_length"].as_i64()),
        max_output_tokens: model["max_tokens"]
            .as_i64()
            .or(model["top_provider"]["max_completion_tokens"].as_i64()),
        price: listed_price(&model["pricing"]).or_else(|| known_price(&slug)),
        name,
        slug,
    })
}

// OpenRouter sends dollars per token as decimal strings, with -1 for variable prices.
fn listed_price(pricing: &Value) -> Option<Price> {
    let pico = |name: &str| {
        let usd: f64 = pricing[name].as_str()?.parse().ok()?;

        (usd >= 0.0).then_some((usd * 1e12).round() as i64)
    };
    let input_pico = pico("prompt")?;

    Some(Price {
        input_pico,
        output_pico: pico("completion")?,
        cache_read_pico: pico("input_cache_read").unwrap_or(input_pico),
        cache_write_pico: pico("input_cache_write").unwrap_or(input_pico),
        long_after_tokens: None,
        long_multiplier: 1,
    })
}

// Anthropic publishes prices only on its site. Checked 2026-12-25.
fn known_price(slug: &str) -> Option<Price> {
    let (input, output, cache_read) = match slug {
        "claude-fable-5-2" => (8_000_000, 40_000_000, 200_000),
        "claude-opus-5-6" | "claude-opus-5-5" => (4_000_000, 20_000_000, 200_000),
        "claude-sonnet-5-6" | "claude-sonnet-5-5" => (2_000_000, 10_000_000, 100_000),
        "claude-haiku-5-5" => (100_000, 500_000, 10_000),
        _ => return None,
    };
    let is_haiku = slug == "claude-haiku-5-5";

    Some(Price {
        input_pico: input,
        output_pico: output,
        cache_read_pico: cache_read,
        cache_write_pico: input * 5 / 4,
        long_after_tokens: is_haiku.then_some(100_000),
        long_multiplier: if is_haiku { 5 } else { 1 },
    })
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
    }
}
