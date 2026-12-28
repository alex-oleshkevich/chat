use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::{ExitCode, Stdio};
use std::time::Duration;
use std::{env, fs, io};

use fulgur_core::{AssetBundle, Config, Margin};
use fulgur_raikiri::{RenderOptions, render_html_with_options};
use image::codecs::jpeg::JpegEncoder;
use laravel::lang;
use lopdf::{Document, Object, Stream};
use regex::{Captures, Regex};
use skrifa::{FontRef, MetadataProvider};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::sync::Semaphore;
use tokio::time::timeout;

/// The argument that turns this program into the renderer.
pub const COMMAND: &str = "paper";
const FONTS: &str = "resources/fonts";
/// What browsers do by themselves and the renderer does not.
const BROWSER_STYLES: &str = "[hidden] { display: none } summary { list-style: none }";
const LONGEST: Duration = Duration::from_secs(20);

static ROOM: Semaphore = Semaphore::const_new(2);

/// A PDF of a page. A model wrote the page, and a wrong one can take all the memory or never end, so it is rendered in a
/// process of its own, which knows no secrets.
pub async fn of(html: String) -> laravel::Result<Vec<u8>> {
    let _place = ROOM.acquire().await?;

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
    let done = child.wait_with_output().await?;
    if !done.status.success() {
        let words = String::from_utf8_lossy(&done.stderr);
        return Err(io::Error::other(format!("{}: {}", done.status, words.trim())));
    }

    Ok(done.stdout)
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
    let html = with_plain_headings(&with_our_fonts(&with_width_of_paper(&html)));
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
    for object in document.objects.values_mut() {
        if let Object::Stream(stream) = object
            && let Some(photograph) = photograph(stream)
        {
            stream.set_content(photograph);
            stream.dict.set("Filter", "DCTDecode");
            stream.dict.remove(b"DecodeParms");
        }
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

/// The renderer takes every sheet for a phone 480 pixels wide, and ignores a clamp() of different units.
fn with_width_of_paper(html: &str) -> String {
    let lying = Regex::new(r"@page[^{]*\{[^}]*\blandscape\b").unwrap().is_match(html);
    let (width, height) = if lying { (1123.0, 794.0) } else { (794.0, 1123.0) };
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

    let html = Regex::new(r"@media[^{]*")
        .unwrap()
        .replace_all(html, |rule: &Captures| {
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

    Regex::new(r"\b(?:clamp|min|max)\([^;{}]*")
        .unwrap()
        .replace_all(&html, |sizes: &Captures| {
            size.replace_all(&sizes[0], |found: &Captures| {
                format!("{:.2}px", pixels(&found[1], &found[2]))
            })
            .into_owned()
        })
        .into_owned()
}

/// The server has no fonts but ours, and every unknown one turns into Inter.
fn with_our_fonts(html: &str) -> String {
    let named = |generic: &str| Regex::new(&format!(r#"([,:]\s*)(?:ui-)?{generic}(\s*[;}}"'!])"#)).unwrap();
    let html = named("serif").replace_all(html, "${1}Lora${2}");

    named("monospace")
        .replace_all(&html, "${1}JetBrains Mono${2}")
        .into_owned()
}

/// Letters cut out of a gradient would come out as an empty bar.
fn with_plain_headings(html: &str) -> String {
    Regex::new(r"(?:-webkit-)?background-clip:\s*text")
        .unwrap()
        .replace_all(
            html,
            "background:none!important;color:inherit!important;-webkit-text-fill-color:currentColor!important",
        )
        .into_owned()
}

/// One sign without a font spoils the whole PDF, so it goes away. Words in such letters stay and spoil it: a PDF without
/// them would be a lie.
fn without_strange_signs(html: &str, fonts: &AssetBundle) -> Result<String, Box<dyn std::error::Error>> {
    let fonts: Vec<FontRef> = fonts
        .fonts
        .iter()
        .map(|font| FontRef::new(font))
        .collect::<Result<_, _>>()?;
    let mut known: HashMap<char, bool> = HashMap::new();

    Ok(html
        .chars()
        .filter(|&sign| {
            sign.is_ascii()
                || sign.is_alphabetic()
                || *known
                    .entry(sign)
                    .or_insert_with(|| fonts.iter().any(|font| font.charmap().map(sign).is_some()))
        })
        .collect())
}

fn fonts_of(html: &str) -> Result<AssetBundle, Box<dyn std::error::Error>> {
    let page = html.replace(' ', "");
    let mut files: Vec<String> = fs::read_dir(FONTS)?
        .map(|file| Ok(file?.file_name().to_string_lossy().into_owned()))
        .collect::<io::Result<_>>()?;
    files.retain(|file| {
        file.split_once('-')
            .is_some_and(|(family, _)| ["Inter", "NotoEmoji"].contains(&family) || page.contains(family))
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
        let phone = "@media (max-width: 640px) { p { color: red } }";
        assert_eq!(with_width_of_paper(phone), "@media (max-width:0) { p { color: red } }");
        let table = "@media print and (min-width: 48em) { p { font-size: clamp(1rem, 5vw, 3rem) } }";
        assert_eq!(
            with_width_of_paper(table),
            "@media print and (min-width:0) { p { font-size: clamp(16.00px, 39.70px, 48.00px) } }"
        );
        let wide = "@page { size: A4 landscape } @media (min-width: 1000px) { p { max-width: 50vw } }";
        assert!(with_width_of_paper(wide).ends_with("@media (min-width:0) { p { max-width: 50vw } }"));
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
