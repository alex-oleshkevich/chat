//! The pictures of connected services.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::sync::LazyLock;

use base64::prelude::{BASE64_STANDARD, Engine};
use laravel::cache;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};
use tokio::time::timeout;
use url::Url;

use crate::actions::connections::{CATALOG, Connection, host_of};
use crate::actions::web;

const MOST_PAGE_BYTES: usize = 1024 * 1024;
const MOST_LOGO_BYTES: usize = 256 * 1024;
const FIND_IN: std::time::Duration = std::time::Duration::from_secs(15);
const MOST_TRIES: usize = 4;

/// The logos we keep ourselves, by the host of the service.
static KEPT: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    #[derive(Deserialize)]
    struct Offer {
        url: String,
        logo: Option<String>,
    }
    let offers: Vec<Offer> = serde_json::from_str(CATALOG).expect("the catalog is valid");

    offers
        .into_iter()
        .filter_map(|offer| Some((host_of(&offer.url), offer.logo?)))
        .collect()
});

#[derive(Debug, Deserialize, Serialize)]
pub struct Logo {
    pub mime: String,
    data: String,
}

impl Logo {
    fn from(bytes: &[u8]) -> Option<Self> {
        Some(Self {
            mime: picture(bytes)?.to_owned(),
            data: BASE64_STANDARD.encode(bytes),
        })
    }

    pub fn bytes(&self) -> laravel::Result<Vec<u8>> {
        Ok(BASE64_STANDARD.decode(&self.data)?)
    }
}

pub fn address(connection: &Connection) -> String {
    KEPT.get(&host_of(&connection.url))
        .cloned()
        .unwrap_or_else(|| format!("/connections/{}/logo", connection.uid))
}

pub async fn of_site(url: &str) -> laravel::Result<Option<Logo>> {
    cache::remember(&format!("logo:{}", host_of(url)), 1.days(), async || {
        Ok(timeout(FIND_IN, search(url)).await.ok().flatten())
    })
    .await
}

/// A server for connections often has no page of its own, so the site it belongs to is asked next.
async fn search(url: &str) -> Option<Logo> {
    let own = Url::parse(url).ok()?.join("/").ok()?;
    let mut homes = vec![own.clone()];
    let mut host = own.domain().unwrap_or_default();
    while let Some((_, parent)) = host.split_once('.').filter(|(_, parent)| parent.contains('.')) {
        homes.push(Url::parse(&format!("https://{parent}/")).ok()?);
        host = parent;
    }

    for home in homes {
        if let Some(logo) = on_page(&home).await {
            return Some(logo);
        }
    }

    None
}

async fn on_page(home: &Url) -> Option<Logo> {
    let mut places = match web::fetch(home.as_str(), MOST_PAGE_BYTES).await {
        Ok(page) => named(&String::from_utf8_lossy(&page.bytes), &page.url),
        Err(_) => Vec::new(),
    };
    places.truncate(MOST_TRIES);
    places.push(home.join("/favicon.ico").ok()?);

    for place in places {
        if let Ok(found) = web::fetch(place.as_str(), MOST_LOGO_BYTES).await
            && found.bytes.len() < MOST_LOGO_BYTES
            && let Some(logo) = Logo::from(&found.bytes)
        {
            return Some(logo);
        }
    }

    None
}

/// The icons a page names itself, the sharpest first.
fn named(html: &str, page: &Url) -> Vec<Url> {
    let Ok(reader) = dom_smoothie::Readability::new(html, None, None) else {
        return Vec::new();
    };
    let mut icons: Vec<(u32, Url)> = reader
        .doc
        .select("link[rel][href]")
        .iter()
        .filter_map(|link| {
            let attr = |name| link.attr(name).unwrap_or_default().to_lowercase();
            let kind = attr("rel");
            let apple = kind.starts_with("apple-touch-icon");
            if !apple && !kind.split_whitespace().any(|word| word == "icon") {
                return None;
            }
            let place = page.join(&link.attr("href")?).ok()?;
            let size = attr("sizes").split('x').next().and_then(|size| size.parse().ok());
            let sharpness = if place.path().ends_with(".svg") || attr("type").contains("svg") {
                u32::MAX
            } else {
                size.unwrap_or(if apple { 180 } else { 16 })
            };

            Some((sharpness, place))
        })
        .collect();
    icons.sort_by_key(|(sharpness, _)| Reverse(*sharpness));

    icons.into_iter().map(|(_, place)| place).collect()
}

/// Sites call their icons anything, so the bytes tell what it is.
fn picture(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0, 0, 1, 0, ..] => Some("image/x-icon"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => {
            let start = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).to_lowercase();

            (start.contains("<svg") && !start.contains("<html")).then_some("image/svg+xml")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sharpest_icon_of_a_page_is_first() {
        let page = Url::parse("https://example.com/en/").unwrap();
        let html = r##"<head><link rel="stylesheet" href="/a.css"><link rel="mask-icon" href="/mask.svg">
            <link rel="shortcut icon" href="/small.ico"><link rel="icon" sizes="32x32" href="32.png">
            <link rel="apple-touch-icon" href="//cdn.example.com/apple.png"><link rel="icon" href="/logo.svg"></head>"##;
        let places: Vec<String> = named(html, &page).iter().map(ToString::to_string).collect();

        assert_eq!(
            places,
            [
                "https://example.com/logo.svg",
                "https://cdn.example.com/apple.png",
                "https://example.com/en/32.png",
                "https://example.com/small.ico"
            ]
        );
    }

    #[test]
    fn a_page_is_not_a_picture() {
        assert_eq!(picture(b"<!doctype html><html><svg></svg></html>"), None);
        assert_eq!(picture(b"<?xml version='1.0'?><svg xmlns='x'/>"), Some("image/svg+xml"));
        assert_eq!(picture(b""), None);
    }
}
