use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use laravel::http::client::{self, reqwest};
use laravel::lang;
use laravel::stream::TryStreamExt;
use tokio::task::spawn_blocking;
use url::{Host, Url};

const MAX_PAGE_BYTES: usize = 5 * 1024 * 1024;
const MAX_HOPS: usize = 5;

pub struct Fetched {
    pub url: Url,
    pub mime: String,
    pub bytes: Vec<u8>,
}

pub struct WebPage {
    pub url: String,
    pub title: String,
    pub text: String,
}

/// Fetches a page a stranger chose. Every hop is resolved here and pinned, so neither a redirect nor a changing
/// DNS answer can lead into the internal network.
pub async fn fetch(address: &str, most: usize) -> laravel::Result<Fetched> {
    let mut url = Url::parse(address.trim()).map_err(|_| refused())?;

    for _ in 0..MAX_HOPS {
        let (host, addresses) = resolve(&url).await?;
        let response = client::get(url.as_str())
            .header("user-agent", "Mozilla/5.0 (compatible; ChatReader/1.0)")
            .header(
                "accept",
                "text/html,application/xhtml+xml,application/pdf,text/plain,*/*;q=0.5",
            )
            .total_timeout(Duration::from_secs(20))
            .configure_transport(move |transport| {
                transport
                    .no_proxy()
                    .redirect(reqwest::redirect::Policy::none())
                    .resolve_to_addrs(&host, &addresses)
            })
            .stream()
            .await
            .map_err(|_| laravel::abort_with(422, lang::get!("The page does not open.")))?;

        if response.status().is_redirection() {
            let next = response
                .header("location")
                .map(ToString::to_string)
                .ok_or_else(refused)?;
            url = url.join(&next).map_err(|_| refused())?;
            continue;
        }
        if !response.status().is_success() {
            let status = response.status().as_u16();
            laravel::abort!(
                422,
                "{}",
                lang::get!("The page does not open, the site answered :status.", status = status)
            );
        }

        let mime = response
            .header("content-type")
            .map(|value| value.to_string().to_lowercase())
            .unwrap_or_default();
        let mut bytes = Vec::new();
        let mut chunks = response.chunks();
        while let Some(chunk) = chunks.try_next().await? {
            bytes.extend_from_slice(&chunk);
            if bytes.len() > most {
                bytes.truncate(most);
                break;
            }
        }

        return Ok(Fetched { url, mime, bytes });
    }

    Err(refused())
}

fn refused() -> laravel::Error {
    laravel::abort_with(422, lang::get!("This address cannot be opened."))
}

pub async fn resolve(url: &Url) -> laravel::Result<(String, Vec<SocketAddr>)> {
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err(refused());
    }
    let port = url.port_or_known_default().ok_or_else(refused)?;
    let host = url.host_str().ok_or_else(refused)?.to_owned();
    let addresses: Vec<SocketAddr> = match url.host() {
        Some(Host::Ipv4(ip)) => vec![(ip, port).into()],
        Some(Host::Ipv6(ip)) => vec![(ip, port).into()],
        _ => tokio::net::lookup_host((host.as_str(), port))
            .await
            .map_err(|_| laravel::abort_with(422, lang::get!("There is no such site.")))?
            .collect(),
    };
    if addresses.is_empty() || addresses.iter().any(|address| !is_reachable(address.ip())) {
        return Err(refused());
    }

    Ok((host, addresses))
}

/// Development servers live on this machine; a release never reaches them.
pub fn is_reachable(ip: IpAddr) -> bool {
    is_public(ip) || (cfg!(debug_assertions) && ip.is_loopback())
}

fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();

            !(ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_multicast()
                || ip.is_broadcast()
                || ip.is_documentation()
                || a == 0
                || a >= 240
                || (a == 100 && (64..128).contains(&b))
                || (a == 192 && b == 0 && c == 0)
                || (a == 198 && (b == 18 || b == 19)))
        }
        IpAddr::V6(ip) => {
            if let Some(inner) = ip.to_ipv4_mapped() {
                return is_public(inner.into());
            }
            let [first, second, ..] = ip.segments();

            // Global unicast only, without the ranges that wrap an IPv4 address: 6to4 and Teredo.
            (0x2000..0x4000).contains(&first)
                && first != 0x2002
                && !(first == 0x2001 && second < 0x200)
                && !(first == 0x2001 && second == 0xdb8)
        }
    }
}

/// The words of a page or a letter, without its looks.
pub fn words(html: &str) -> String {
    let Ok(reader) = dom_smoothie::Readability::new(html, None, None) else {
        return String::new();
    };

    reader.doc.select("body").formatted_text().trim().to_owned()
}

pub async fn read_page(address: &str) -> laravel::Result<WebPage> {
    let page = fetch(address, MAX_PAGE_BYTES).await?;

    spawn_blocking(move || {
        let url = page.url.to_string();
        let host = page.url.host_str().unwrap_or_default().to_owned();
        if page.mime.contains("pdf") || page.bytes.starts_with(b"%PDF") {
            let text = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem(&page.bytes).ok())
                .ok()
                .flatten()
                .unwrap_or_default();

            return Ok(WebPage { url, title: host, text });
        }
        let body = String::from_utf8_lossy(&page.bytes).into_owned();
        if !page.mime.contains("html") {
            return Ok(WebPage {
                url,
                title: host,
                text: body,
            });
        }

        let config = dom_smoothie::Config {
            text_mode: dom_smoothie::TextMode::Markdown,
            ..dom_smoothie::Config::default()
        };
        let mut reader = dom_smoothie::Readability::new(body.as_str(), Some(&url), Some(config))
            .map_err(|_| laravel::abort_with(422, lang::get!("The page has no readable text.")))?;
        let title = reader.get_article_title().to_string();
        let text = match reader.parse() {
            Ok(article) => article.text_content.to_string(),
            Err(_) => reader
                .doc
                .select("body")
                .text()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" "),
        };

        Ok(WebPage {
            url,
            title: if title.trim().is_empty() { host } else { title },
            text,
        })
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_addresses_are_reachable() {
        for inside in [
            "127.0.0.1",
            "10.210.0.1",
            "172.17.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.94.105.55",
            "0.0.0.0",
            "::1",
            "fe80::1",
            "fd00::1",
            "::ffff:10.0.0.1",
            "2002:7f00:1::",
            "64:ff9b::7f00:1",
        ] {
            assert!(!is_public(inside.parse().unwrap()), "{inside}");
        }
        for outside in ["1.1.1.1", "89.167.14.128", "2606:4700::1111"] {
            assert!(is_public(outside.parse().unwrap()), "{outside}");
        }
    }
}
