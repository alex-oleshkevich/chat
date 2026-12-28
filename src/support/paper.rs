use std::cell::RefCell;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::{ExitCode, Stdio};
use std::time::Duration;
use std::{env, fs, io};

use fulgur_core::{AssetBundle, Config, Margin};
use fulgur_raikiri::{RenderOptions, render_html_with_options};
use html_escape::decode_html_entities;
use image::codecs::jpeg::JpegEncoder;
use laravel::lang;
use lopdf::{Document, Object, Stream};
use regex::{Captures, Regex};
use skrifa::{FontRef, MetadataProvider};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::Semaphore;
use tokio::time::timeout;
use tokio::try_join;
use unicode_normalization::UnicodeNormalization;

/// The argument that turns this program into the renderer.
pub const COMMAND: &str = "paper";
const FONTS: &str = "resources/fonts";
/// What browsers do by themselves and the renderer does not.
const BROWSER_STYLES: &str = "[hidden] { display: none } summary { list-style: none }";
const LONGEST: Duration = Duration::from_secs(20);
const HEAVIEST: u64 = 50 * 1024 * 1024;

static ROOM: Semaphore = Semaphore::const_new(2);

/// A PDF of a page. A model wrote the page, and a wrong one can take all the memory or never end, so it is rendered in a
/// process of its own, which knows no secrets. The page is put together when its turn comes, so those in the queue are light.
pub async fn of(page: impl Future<Output = laravel::Result<String>>) -> laravel::Result<Vec<u8>> {
    let _place = ROOM.acquire().await?;
    let html = page.await?;

    match timeout(LONGEST, render(html)).await {
        Ok(Ok(paper)) => return Ok(paper),
        Ok(Err(error)) => tracing::warn!(%error, "a page did not become a PDF"),
        Err(_) => tracing::warn!("a page took too long to become a PDF"),
    }

    laravel::abort!(
        422,
        "{}",
        lang::get!("This page did not become a PDF. Choose Print in the download menu instead.")
    )
}

async fn render(html: String) -> io::Result<Vec<u8>> {
    // Tests are a program of their own, and Cargo tells them where this one is.
    let program = env::var_os("CARGO_BIN_EXE_chat").map_or_else(env::current_exe, |path| Ok(path.into()))?;
    let mut child = Command::new(program)
        .arg(COMMAND)
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(html.as_bytes()).await?;
    }
    drop(html);

    let (mut paper, mut words) = (Vec::new(), String::new());
    if let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) {
        let (mut stdout, mut stderr) = (stdout.take(HEAVIEST + 1), stderr.take(10_000));
        try_join!(stdout.read_to_end(&mut paper), stderr.read_to_string(&mut words))?;
    }
    if paper.len() as u64 > HEAVIEST {
        return Err(io::Error::other("it is too heavy"));
    }
    let status = child.wait().await?;
    if !status.success() {
        return Err(io::Error::other(format!("{status}: {}", words.trim())));
    }

    Ok(paper)
}

/// The renderer itself: a page comes in, a PDF goes out.
pub fn command() -> ExitCode {
    // When the memory runs out, the system ends this process and not the server.
    let _ = fs::write("/proc/self/oom_score_adj", "1000");

    match draw() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

fn draw() -> Result<(), Box<dyn std::error::Error>> {
    let mut html = String::new();
    io::stdin().read_to_string(&mut html)?;
    let html = with_styles_for_paper(&html);
    let mut fonts = fonts_of(&html)?;
    fonts.add_css(BROWSER_STYLES);
    let html = without_strange_signs(&html, &fonts)?;
    let config = Config {
        margin: Margin::uniform_mm(10.0),
        ..Config::default()
    };
    // Without a folder the page reads no files, and there is no network in the renderer at all.
    let paper = render_html_with_options(
        &html,
        None,
        &config,
        &RenderOptions {
            assets: Some(&fonts),
            system_fonts: false,
            ..RenderOptions::default()
        },
    )?;

    Ok(io::stdout().write_all(&with_light_pictures(paper))?)
}

/// The renderer unpacks photographs, so a page with two of them would weigh ten times more than they do.
fn with_light_pictures(paper: Vec<u8>) -> Vec<u8> {
    let Ok(mut document) = Document::load_mem(&paper) else {
        return paper;
    };
    let mut lighter = false;
    for object in document.objects.values_mut() {
        if let Object::Stream(stream) = object
            && let Some(photograph) = photograph(stream)
        {
            stream.set_content(photograph);
            stream.dict.set("Filter", "DCTDecode");
            stream.dict.remove(b"DecodeParms");
            lighter = true;
        }
    }
    if !lighter {
        return paper;
    }
    let mut light = Vec::new();

    match document.save_to(&mut light) {
        Ok(()) if light.len() < paper.len() => light,
        _ => paper,
    }
}

/// The picture as JPEG, when that is smaller. Drawings of few colors are not.
fn photograph(stream: &Stream) -> Option<Vec<u8>> {
    let is = |key: &[u8], name: &[u8]| {
        stream
            .dict
            .get(key)
            .and_then(Object::as_name)
            .is_ok_and(|found| found == name)
    };
    if !is(b"Subtype", b"Image") || !is(b"ColorSpace", b"DeviceRGB") || !is(b"Filter", b"FlateDecode") {
        return None;
    }
    let side = |key: &[u8]| u32::try_from(stream.dict.get(key).ok()?.as_i64().ok()?).ok();
    let picture = image::RgbImage::from_raw(side(b"Width")?, side(b"Height")?, stream.decompressed_content().ok()?)?;
    let mut made = Vec::new();
    picture
        .write_with_encoder(JpegEncoder::new_with_quality(&mut made, 85))
        .ok()?;

    (made.len() < stream.content.len()).then_some(made)
}

fn with_styles_for_paper(html: &str) -> String {
    let lying = Regex::new(r"@page[^{]*\{[^}]*\blandscape\b").unwrap().is_match(html);
    let sheet = if lying { (1123.0, 794.0) } else { (794.0, 1123.0) };

    in_styles(html, |css| {
        with_plain_headings(&with_our_fonts(&with_width_of_paper(css, sheet)))
    })
}

/// Changes the styles of a page and leaves its words alone.
fn in_styles(html: &str, change: impl Fn(&str) -> String) -> String {
    let part = Regex::new(
        r#"(?is)<!--.*?-->|<script\b.*?</script\s*>|<style\b.*?</style\s*>|<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>"#,
    )
    .unwrap();
    let style = Regex::new(r#"(?i)\s(?:style|font-family|font-size)\s*=\s*(?:"[^"]*"|'[^']*')"#).unwrap();

    part.replace_all(html, |found: &Captures| {
        let part = &found[0];
        let name = part.get(1..7).unwrap_or_default().to_ascii_lowercase();
        match name.as_str() {
            "script" => part.to_owned(),
            _ if part.starts_with("<!--") => part.to_owned(),
            _ if name.starts_with("style") => change(part),
            _ => style.replace_all(part, |css: &Captures| change(&css[0])).into_owned(),
        }
    })
    .into_owned()
}

/// The renderer takes every sheet for a phone 480 pixels wide, and ignores a clamp() of different units.
fn with_width_of_paper(css: &str, (width, height): (f64, f64)) -> String {
    let limit = Regex::new(r"\(\s*(min|max)-width\s*:\s*([\d.]+)(px|r?em)\s*\)").unwrap();
    let size = Regex::new(r"([\d.]+)(vw|vh|r?em)\b").unwrap();
    let pixels = |number: &str, unit: &str| {
        let one = match unit {
            "vw" => width / 100.0,
            "vh" => height / 100.0,
            "px" => 1.0,
            _ => 16.0,
        };

        number.parse::<f64>().unwrap_or_default() * one
    };

    let css = Regex::new(r"@media[^{]*").unwrap().replace_all(css, |rule: &Captures| {
        limit
            .replace_all(&rule[0], |found: &Captures| {
                let edge = pixels(&found[2], &found[3]);
                let fits = if &found[1] == "min" {
                    width >= edge
                } else {
                    width <= edge
                };
                if fits { "(min-width:0)" } else { "(max-width:0)" }
            })
            .into_owned()
    });

    // With what stands in two more pairs of parentheses, such as a calc() of a var().
    Regex::new(r"\b(?:clamp|min|max)\((?:[^(){};]|\((?:[^(){};]|\([^(){};]*\))*\))*\)")
        .unwrap()
        .replace_all(&css, |sizes: &Captures| {
            size.replace_all(&sizes[0], |found: &Captures| {
                format!("{:.2}px", pixels(&found[1], &found[2]))
            })
            .into_owned()
        })
        .into_owned()
}

/// The server has no fonts but ours, and every unknown one turns into Inter.
fn with_our_fonts(css: &str) -> String {
    let named = |generic: &str| Regex::new(&format!(r#"([,:]\s*)(?:ui-)?{generic}(\s*[;}}"'!])"#)).unwrap();
    let css = named("serif").replace_all(css, "${1}Lora${2}");

    named("monospace")
        .replace_all(&css, "${1}JetBrains Mono${2}")
        .into_owned()
}

/// Letters cut out of a gradient would come out as an empty bar.
fn with_plain_headings(css: &str) -> String {
    Regex::new(r"(?i)(\(\s*)?(?:-webkit-)?background-clip\s*:\s*text(?:\s*!\s*important)?")
        .unwrap()
        .replace_all(css, |found: &Captures| match found.get(1) {
            // A question of @supports.
            Some(_) => found[0].to_owned(),
            None => "background:none!important;color:inherit!important;-webkit-text-fill-color:currentColor!important"
                .to_owned(),
        })
        .into_owned()
}

/// One sign without a font spoils the whole PDF, so it gives way to a simple one or goes away. Words in such letters stay
/// and spoil it: a PDF without them would be a lie.
fn without_strange_signs(html: &str, fonts: &AssetBundle) -> Result<String, Box<dyn std::error::Error>> {
    let fonts: Vec<FontRef> = fonts
        .fonts
        .iter()
        .map(|font| FontRef::new(font))
        .collect::<Result<_, _>>()?;
    let has = |sign: char| fonts.iter().any(|font| font.charmap().map(sign).is_some());
    let known: RefCell<HashMap<char, Option<String>>> = RefCell::default();
    // What to write instead of a sign, or nothing when it may stay.
    let instead = |sign: char| {
        if sign.is_ascii() {
            return None;
        }

        known
            .borrow_mut()
            .entry(sign)
            .or_insert_with(|| {
                let simple: String = sign.nfkc().collect();
                if has(sign) {
                    None
                } else if simple.chars().all(|letter| letter.is_alphanumeric() && has(letter)) {
                    Some(simple)
                } else {
                    (!sign.is_alphabetic()).then(String::new)
                }
            })
            .clone()
    };

    let mut plain = String::with_capacity(html.len());
    for sign in html.chars() {
        match instead(sign) {
            None => plain.push(sign),
            Some(simple) => plain.push_str(&simple),
        }
    }
    let plain = Regex::new(r"&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);")
        .unwrap()
        .replace_all(&plain, |code: &Captures| {
            decode_html_entities(&code[0])
                .chars()
                .find_map(instead)
                .unwrap_or_else(|| code[0].to_owned())
        });
    let code = Regex::new(r"\\([0-9a-fA-F]{1,6})\s?").unwrap();

    Ok(in_styles(&plain, |css| {
        code.replace_all(css, |code: &Captures| {
            u32::from_str_radix(&code[1], 16)
                .ok()
                .and_then(char::from_u32)
                .and_then(instead)
                .unwrap_or_else(|| code[0].to_owned())
        })
        .into_owned()
    }))
}

fn fonts_of(html: &str) -> Result<AssetBundle, Box<dyn std::error::Error>> {
    let page = html.replace(' ', "").to_ascii_lowercase();
    let mut files: Vec<String> = fs::read_dir(FONTS)?
        .map(|file| Ok(file?.file_name().to_string_lossy().into_owned()))
        .collect::<io::Result<_>>()?;
    files.retain(|file| {
        file.split_once('-').is_some_and(|(family, _)| {
            ["Inter", "NotoEmoji"].contains(&family) || page.contains(&family.to_ascii_lowercase())
        })
    });
    // The first font stands in for the unknown ones.
    files.sort_by_key(|file| (!file.starts_with("Inter-"), file.clone()));

    let mut fonts = AssetBundle::new();
    for file in files {
        fonts.add_font_bytes(fs::read(format!("{FONTS}/{file}"))?)?;
    }

    Ok(fonts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sheet_of_paper_is_not_a_phone() {
        let on_paper = |css: &str| with_styles_for_paper(&format!("<style>{css}</style>"));
        assert_eq!(
            on_paper("@media (max-width: 640px) { p { color: red } }"),
            "<style>@media (max-width:0) { p { color: red } }</style>"
        );
        assert_eq!(
            on_paper("@media print and (min-width: 48em) { p { font-size: clamp(1rem, calc(1rem + 5vw), 3rem) } }"),
            "<style>@media print and (min-width:0) { p { font-size: clamp(16.00px, calc(16.00px + 39.70px), 48.00px) } }</style>"
        );
        let wide = "@page { size: A4 landscape } @media (min-width: 1000px) { p { max-width: 50vw } }";
        assert!(on_paper(wide).ends_with("@media (min-width:0) { p { max-width: 50vw } }</style>"));
    }

    #[test]
    fn only_styles_change_and_words_stay() {
        let words = "min(a, b) with 2rem, font: serif; background-clip: text;";
        let page = format!(
            "<!-- <p style='font:serif'> --><h1 class=a style=\"font-size: clamp(1rem, 4vw, 3rem)\">{words}</h1><p style='font-family: Georgia, serif'>{words}"
        );
        assert_eq!(
            with_styles_for_paper(&page),
            format!(
                "<!-- <p style='font:serif'> --><h1 class=a style=\"font-size: clamp(16.00px, 31.76px, 48.00px)\">{words}</h1><p style='font-family: Georgia, Lora'>{words}"
            )
        );

        let asked = "<style>@supports (background-clip: text) { h1 { color: red } }</style>";
        assert_eq!(with_styles_for_paper(asked), asked);
        assert!(!with_styles_for_paper("<h1 style='background-clip: text !important'>").contains("important !"));
    }

    #[test]
    fn a_sign_without_a_font_gives_way() {
        let fonts = fonts_of("").unwrap();
        let plain = |html: &str| without_strange_signs(html, &fonts).unwrap();

        assert_eq!(
            plain("a\u{e000} &#xe000;&#57344;b &amp; &#8364; &eacute;"),
            "a b &amp; &#8364; &eacute;"
        );
        assert_eq!(plain("Part \u{2160}, \u{1d401}old, &#x211d;"), "Part I, Bold, R");
        assert_eq!(
            plain("<style>p::before{content:'\\e000 \\20ac '}</style>C:\\e000"),
            "<style>p::before{content:'\\20ac '}</style>C:\\e000"
        );
        assert_eq!(plain("\u{10d0}"), "\u{10d0}");
    }

    #[test]
    fn photographs_stay_light() {
        let mut noise = 1_u32;
        let grain = image::RgbImage::from_fn(300, 300, |x, _| {
            noise = noise.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            image::Rgb([(x / 2) as u8 + (noise >> 28) as u8; 3])
        });
        let mut picture = Stream::new(
            lopdf::Dictionary::from_iter([
                ("Subtype", Object::from("Image")),
                ("ColorSpace", Object::from("DeviceRGB")),
                ("Width", Object::from(300)),
                ("Height", Object::from(300)),
            ]),
            grain.into_raw(),
        );
        picture.compress().unwrap();
        let mut document = Document::with_version("1.7");
        document.add_object(picture);
        let mut paper = Vec::new();
        document.save_to(&mut paper).unwrap();

        assert!(with_light_pictures(paper.clone()).len() < paper.len() / 2);
    }
}
