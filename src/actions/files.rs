use std::io::{Cursor, Read};

use calamine::Reader;
use laravel::prelude::*;
use laravel::{db, lang, storage, str};
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;
use tokio::task::spawn_blocking;

use crate::actions::plans;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

pub const MAX_BYTES: u64 = 50 * 1024 * 1024;
const MAX_TEXT: usize = 4_000_000;
const MAX_UNPACKED: u64 = 64 * 1024 * 1024;
// The widest run of empty cells written out.
const MAX_GAP: u32 = 50;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum FileKind {
    Image,
    Video,
    Audio,
    Pdf,
    Sheet,
    Document,
    Text,
    Other,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FileCard {
    pub uid: String,
    pub name: String,
    pub kind: FileKind,
    pub mime: String,
    pub bytes: i64,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub note: Option<String>,
    pub origin: String,
}

#[derive(Clone, Debug, db::FromRow)]
pub struct StoredFile {
    pub id: i64,
    pub uid: String,
    pub name: String,
    pub mime: String,
    pub kind: FileKind,
    pub bytes: i64,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub origin: String,
    pub text: Option<String>,
    pub note: Option<String>,
}

impl StoredFile {
    pub fn path(&self) -> String {
        path(&self.uid)
    }

    pub fn card(&self) -> FileCard {
        FileCard {
            uid: self.uid.clone(),
            name: self.name.clone(),
            kind: self.kind,
            mime: self.mime.clone(),
            bytes: self.bytes,
            width: self.width,
            height: self.height,
            note: self.note.clone(),
            origin: self.origin.clone(),
        }
    }
}

#[derive(Default)]
pub struct Origin {
    pub chat_id: Option<i64>,
    pub parent_id: Option<i64>,
    pub prompt: Option<String>,
    pub model_name: Option<String>,
    pub edited: bool,
}

fn path(uid: &str) -> String {
    format!("files/{}/{uid}", &uid[uid.len() - 2..])
}

/// The type comes from the content. Only text formats, which have no signature, are judged by their name.
fn recognize(name: &str, detected: Option<&str>) -> (FileKind, String) {
    let extension = name
        .rsplit_once('.')
        .map(|(_, end)| end.to_lowercase())
        .unwrap_or_default();
    let office = |kind, mime: &str| (kind, mime.to_owned());

    match detected {
        Some(mime @ ("image/png" | "image/jpeg" | "image/webp" | "image/gif")) => (FileKind::Image, mime.to_owned()),
        Some("application/pdf") => office(FileKind::Pdf, "application/pdf"),
        Some(mime) if mime.starts_with("video/") => (FileKind::Video, mime.to_owned()),
        Some(mime) if mime.starts_with("audio/") => (FileKind::Audio, mime.to_owned()),
        Some(_) => match extension.as_str() {
            "xlsx" | "xlsm" | "xlsb" | "xls" | "ods" => office(FileKind::Sheet, "application/vnd.ms-excel"),
            "docx" | "pptx" | "odt" => office(FileKind::Document, "application/msword"),
            _ => office(FileKind::Other, "application/octet-stream"),
        },
        None => match extension.as_str() {
            "csv" | "tsv" => office(FileKind::Sheet, "text/csv"),
            _ => office(FileKind::Text, "text/plain; charset=utf-8"),
        },
    }
}

pub async fn store(
    user: &User,
    seat: &Seat,
    name: &str,
    detected: Option<&str>,
    bytes: Vec<u8>,
    from: Origin,
) -> laravel::Result<StoredFile> {
    let (mut kind, mut mime) = recognize(name, detected);
    if kind == FileKind::Text && (bytes.contains(&0) || std::str::from_utf8(&bytes).is_err()) {
        (kind, mime) = (FileKind::Other, "application/octet-stream".to_owned());
    }
    let size = i64::try_from(bytes.len())?;
    plans::check_space(user.id, size).await?;
    let uid = str::ulid().to_string().to_lowercase();
    storage::put(&path(&uid), bytes.clone()).await?;

    let label = name.to_owned();
    let read = spawn_blocking(move || std::panic::catch_unwind(|| read(kind, &label, &bytes)))
        .await?
        .unwrap_or_default();
    let (width, height) = read.size.unzip();
    let (text, note, now) = (read.text, read.note, now_ms());
    let origin = match (&from.prompt, from.edited) {
        (_, true) => "edited",
        (Some(_), _) => "generated",
        _ => "upload",
    };
    let (workspace_id, user_id) = (seat.workspace_id, user.id);
    let name: String = name.chars().take(200).collect();

    let kept = db::transaction(async |_| {
        plans::check_space(user_id, size).await?;

        db::query!(
        "INSERT INTO files (uid, workspace_id, user_id, chat_id, parent_id, name, mime, kind, origin, bytes, width, height,
           prompt, model_name, text, note, created_at)
         VALUES ({uid}, {workspace_id}, {user_id}, {from.chat_id}, {from.parent_id}, {name}, {mime}, {kind}, {origin}, {size},
           {width}, {height}, {from.prompt}, {from.model_name}, {text}, {note}, {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)
    })
    .await;
    let id = match kept {
        Ok(id) => id,
        Err(error) => {
            storage::delete(&path(&uid)).await?;
            return Err(error);
        }
    };

    Ok(StoredFile {
        id,
        uid,
        name,
        mime,
        kind,
        bytes: size,
        width,
        height,
        origin: origin.to_owned(),
        text,
        note,
    })
}

/// A file is open to its owner and to everyone in a chat it was used in.
pub async fn find(user: &User, uid: &str) -> laravel::Result<StoredFile> {
    let user_id = user.id;

    db::query!(
        "SELECT f.id, f.uid, f.name, f.mime, f.kind, f.bytes, f.width, f.height, f.origin, f.text, f.note FROM files f
         WHERE f.uid = {uid} AND f.deleted_at IS NULL AND ((f.user_id = {user_id} AND EXISTS (SELECT 1 FROM members s WHERE s.workspace_id = f.workspace_id AND s.user_id = {user_id} AND s.disabled_at IS NULL)) OR EXISTS (
           SELECT 1 FROM message_files mf JOIN messages m ON m.id = mf.message_id JOIN chat_access a ON a.chat_id = m.chat_id
           WHERE mf.file_id = f.id AND a.user_id = {user_id}))"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

pub async fn attach(message_id: i64, file_id: i64) -> laravel::Result<()> {
    db::query!(
        "INSERT INTO message_files (message_id, file_id) VALUES ({message_id}, {file_id}) ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

/// Of the files a model made over and over in one answer, only the last one is wanted.
pub async fn replace_drafts(message_id: i64, file: &StoredFile) -> laravel::Result<()> {
    let now = now_ms();
    db::query!(
        "UPDATE files SET deleted_at = {now}
         WHERE id <> {file.id} AND name = {file.name} AND kind = {file.kind} AND origin = 'generated' AND deleted_at IS NULL
           AND id IN (SELECT file_id FROM message_files WHERE message_id = {message_id})"
    )
    .update()
    .await?;

    Ok(())
}

pub async fn of_message(message_id: i64) -> laravel::Result<Vec<StoredFile>> {
    db::query!(
        "SELECT f.id, f.uid, f.name, f.mime, f.kind, f.bytes, f.width, f.height, f.origin, f.text, f.note
         FROM message_files mf JOIN files f ON f.id = mf.file_id
         WHERE mf.message_id = {message_id} AND f.deleted_at IS NULL ORDER BY f.id"
    )
    .select_as()
    .await
}

pub async fn bytes(file: &StoredFile) -> laravel::Result<Vec<u8>> {
    let limit = MAX_BYTES.max(u64::try_from(file.bytes).unwrap_or(0));

    Ok(storage::get_with_limit(&file.path(), limit).await?.to_vec())
}

pub async fn erase(uid: &str) -> laravel::Result<()> {
    storage::delete(&path(uid)).await?;
    for copy in [Copy::Preview, Copy::Page] {
        storage::delete(&copy.path(uid)).await?;
    }
    db::query!("DELETE FROM files WHERE uid = {uid}").delete().await?;

    Ok(())
}

/// A smaller copy of a picture.
#[derive(Clone, Copy)]
enum Copy {
    Preview,
    Page,
}

impl Copy {
    fn side(self) -> u32 {
        match self {
            Self::Preview => 720,
            Self::Page => 1600,
        }
    }

    fn path(self, uid: &str) -> String {
        let ending = match self {
            Self::Preview => "preview",
            Self::Page => "page",
        };

        format!("{}.{ending}", path(uid))
    }
}

const MOST_SIDE: u32 = 16_000;

/// Unpacked pictures are large, so only a few are held in memory at once.
pub static UNPACKING: Semaphore = Semaphore::const_new(2);

/// The path of a small copy, made at the first request.
pub async fn preview(file: &StoredFile) -> laravel::Result<String> {
    smaller(file, Copy::Preview).await
}

/// A picture to put into a page: its type and bytes.
pub async fn for_page(file: &StoredFile) -> laravel::Result<(&'static str, Vec<u8>)> {
    let bytes = storage::get_with_limit(&smaller(file, Copy::Page).await?, MAX_BYTES)
        .await?
        .to_vec();
    let mime = image::guess_format(&bytes).map_or("application/octet-stream", |format| format.to_mime_type());

    Ok((mime, bytes))
}

async fn smaller(file: &StoredFile, copy: Copy) -> laravel::Result<String> {
    let most = copy.side();
    let small = [file.width, file.height]
        .into_iter()
        .flatten()
        .all(|side| side <= i64::from(most) * 3 / 2);
    if file.kind != FileKind::Image || file.mime == "image/gif" || (small && file.bytes < 400_000) {
        return Ok(file.path());
    }
    let path = copy.path(&file.uid);
    if storage::exists(&path).await? {
        return Ok(path);
    }

    let _room = UNPACKING.acquire().await?;
    let bytes = bytes(file).await?;
    let Some(made) = spawn_blocking(move || shrink(&bytes, most)).await? else {
        return Ok(file.path());
    };
    storage::put(&path, made).await?;

    Ok(path)
}

pub fn unpack(bytes: &[u8]) -> Option<image::DynamicImage> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MOST_SIDE);
    limits.max_image_height = Some(MOST_SIDE);
    limits.max_alloc = Some(300 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().ok()?;
    let turn = image::ImageDecoder::orientation(&mut decoder).ok()?;
    let mut picture = image::DynamicImage::from_decoder(decoder).ok()?;
    picture.apply_orientation(turn);

    Some(picture)
}

const HEAVY: usize = 1_000_000;

/// Models return photographs as PNG, which a phone loads ten times longer than JPEG.
pub async fn lighten(bytes: Vec<u8>) -> laravel::Result<Vec<u8>> {
    if bytes.len() < HEAVY || !matches!(image::guess_format(&bytes), Ok(image::ImageFormat::Png)) {
        return Ok(bytes);
    }
    let _room = UNPACKING.acquire().await?;

    Ok(spawn_blocking(move || {
        opaque_jpeg(&bytes)
            .filter(|made| made.len() < bytes.len())
            .unwrap_or(bytes)
    })
    .await?)
}

fn opaque_jpeg(bytes: &[u8]) -> Option<Vec<u8>> {
    let picture = unpack(bytes)?.into_rgba8();
    if picture.pixels().any(|pixel| pixel.0[3] < u8::MAX) {
        return None;
    }
    let mut made = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(picture)
        .into_rgb8()
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut made, 92))
        .ok()?;

    Some(made.into_inner())
}

fn shrink(bytes: &[u8], most: u32) -> Option<Vec<u8>> {
    let picture = unpack(bytes)?.thumbnail(most, most * 2);

    let mut made = Cursor::new(Vec::new());
    if picture.color().has_alpha() {
        picture.write_to(&mut made, image::ImageFormat::Png).ok()?;
    } else {
        picture
            .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut made, 82))
            .ok()?;
    }

    Some(made.into_inner())
}

#[derive(Default)]
struct Contents {
    text: Option<String>,
    note: Option<String>,
    size: Option<(i64, i64)>,
}

fn read(kind: FileKind, name: &str, bytes: &[u8]) -> Contents {
    let (text, note) = match kind {
        FileKind::Image => {
            let size = image::ImageReader::new(Cursor::new(bytes))
                .with_guessed_format()
                .ok()
                .and_then(|reader| reader.into_dimensions().ok());

            return Contents {
                size: size.map(|(width, height)| (width.into(), height.into())),
                ..Contents::default()
            };
        }
        FileKind::Pdf => read_pdf(bytes),
        FileKind::Sheet => read_sheet(name, bytes),
        FileKind::Document => (read_office(bytes), None),
        FileKind::Text => (String::from_utf8(bytes.to_vec()).ok(), None),
        _ => (None, None),
    };
    let unreadable = kind != FileKind::Other
        && !matches!(kind, FileKind::Audio | FileKind::Video)
        && text.as_deref().is_none_or(|text| text.trim().is_empty());

    Contents {
        note: note.or_else(|| unreadable.then(|| "no_text".to_owned())),
        text: text
            .map(|text| cut(text, MAX_TEXT))
            .filter(|text| !text.trim().is_empty()),
        size: None,
    }
}

fn cut(mut text: String, most: usize) -> String {
    if text.len() > most {
        let end = (0..=most).rev().find(|at| text.is_char_boundary(*at)).unwrap_or(0);
        text.truncate(end);
    }

    text
}

fn read_pdf(bytes: &[u8]) -> (Option<String>, Option<String>) {
    let Ok(pages) = pdf_extract::extract_text_from_mem_by_pages(bytes) else {
        return (None, None);
    };
    let blank: Vec<String> = pages
        .iter()
        .enumerate()
        .filter(|(_, text)| text.trim().is_empty())
        .map(|(index, _)| (index + 1).to_string())
        .collect();
    if blank.len() == pages.len() {
        return (None, None);
    }
    let text = pages
        .iter()
        .enumerate()
        .map(|(index, text)| format!("[page {}]\n{}\n", index + 1, text.trim()))
        .collect();

    (
        Some(text),
        (!blank.is_empty()).then(|| format!("pages_without_text:{}", blank.join(","))),
    )
}

fn read_sheet(name: &str, bytes: &[u8]) -> (Option<String>, Option<String>) {
    if let Ok(text) = std::str::from_utf8(bytes)
        && !bytes.starts_with(b"PK")
    {
        let rows: Vec<String> = text
            .lines()
            .enumerate()
            .map(|(row, line)| format!("{}\t{line}", row + 1))
            .collect();

        return (Some(format!("[sheet {name}]\n{}", rows.join("\n"))), None);
    }

    if bytes.starts_with(b"PK") {
        let Ok(mut archive) = zip::ZipArchive::new(Cursor::new(bytes)) else {
            return (None, None);
        };
        if archive.by_name("content.xml").is_ok() {
            return (read_office(bytes), None);
        }
        // The sizes written in the archive may lie, so it is unpacked once into nowhere.
        let mut left = MAX_UNPACKED;
        for index in 0..archive.len() {
            let unpacked = archive
                .by_index(index)
                .ok()
                .and_then(|part| std::io::copy(&mut part.take(left + 1), &mut std::io::sink()).ok());
            match unpacked.and_then(|size| left.checked_sub(size)) {
                Some(rest) => left = rest,
                None => return (None, None),
            }
        }
    }

    match calamine::open_workbook_auto_from_rs(Cursor::new(bytes)) {
        Ok(calamine::Sheets::Xlsx(book)) => (Some(read_xlsx(book)), None),
        // shortcut: old .xls files are unpacked whole, at most 65 536 rows by 256 columns; parse them in a separate
        // process if the server runs out of memory on them.
        Ok(mut book) => (Some(read_old_sheets(&mut book)), None),
        Err(_) => (None, None),
    }
}

// Cell by cell: two distant cells must not allocate everything between them.
fn read_xlsx(mut book: calamine::Xlsx<Cursor<&[u8]>>) -> String {
    let mut text = String::new();
    for sheet in book.sheet_names() {
        let Ok(mut cells) = book.worksheet_cells_reader(&sheet) else {
            continue;
        };
        text.push_str(&format!("[sheet {sheet}]"));
        let (mut row, mut column) = (None, 0);
        while let Ok(Some(cell)) = cells.next_cell() {
            if text.len() > MAX_TEXT {
                return text;
            }
            let value = calamine::Data::from(cell.get_value().clone()).to_string();
            if value.is_empty() {
                continue;
            }
            let (at_row, at_column) = cell.get_position();
            if row != Some(at_row) {
                text.push_str(&format!("\n{}\t", at_row + 1));
                (row, column) = (Some(at_row), 0);
            }
            let gap = at_column.saturating_sub(column).min(MAX_GAP) as usize;
            text.push_str(&"\t".repeat(gap));
            text.push_str(&value);
            column = at_column;
        }
        text.push('\n');
    }

    text
}

fn read_old_sheets(book: &mut calamine::Sheets<Cursor<&[u8]>>) -> String {
    let mut text = String::new();
    for sheet in book.sheet_names() {
        let Ok(range) = book.worksheet_range(&sheet) else {
            continue;
        };
        let first = range.start().map_or(0, |(row, _)| row as usize);
        text.push_str(&format!("[sheet {sheet}]\n"));
        for (index, row) in range.rows().enumerate() {
            if text.len() > MAX_TEXT {
                return text;
            }
            let cells: Vec<String> = row.iter().map(ToString::to_string).collect();
            if cells.iter().any(|cell| !cell.is_empty()) {
                text.push_str(&format!("{}\t{}\n", first + index + 1, cells.join("\t")));
            }
        }
    }

    text
}

// Word, PowerPoint and OpenDocument files are zip archives with the text in XML.
fn read_office(bytes: &[u8]) -> Option<String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let mut parts: Vec<String> = archive
        .file_names()
        .filter_map(Result::ok)
        .filter(|name| {
            *name == "word/document.xml"
                || *name == "content.xml"
                || (name.starts_with("ppt/slides/slide") && name.ends_with(".xml"))
        })
        .map(std::borrow::Cow::into_owned)
        .collect();
    parts.sort_by_key(|name| (name.len(), name.clone()));

    let mut text = String::new();
    let mut left = MAX_UNPACKED;
    for (index, part) in parts.iter().enumerate() {
        if left == 0 || text.len() > MAX_TEXT {
            break;
        }
        let mut xml = String::new();
        // A small archive can unpack into gigabytes.
        let read = archive.by_name(part).ok()?.take(left).read_to_string(&mut xml).ok()?;
        left -= read as u64;
        if part.starts_with("ppt/") {
            text.push_str(&format!("[slide {}]\n", index + 1));
        }
        push_xml_text(&xml, &mut text);
    }

    Some(text)
}

fn push_xml_text(xml: &str, text: &mut String) {
    use quick_xml::events::Event;

    let mut reader = quick_xml::Reader::from_str(xml);
    while text.len() <= MAX_TEXT {
        match reader.read_event() {
            Ok(Event::Text(part)) => {
                text.push_str(&part);
            }
            Ok(Event::GeneralRef(name)) => match name.as_ref() {
                "amp" => text.push('&'),
                "lt" => text.push('<'),
                "gt" => text.push('>'),
                "quot" => text.push('"'),
                "apos" => text.push('\''),
                _ => {}
            },
            Ok(Event::End(tag)) => match tag.local_name().as_ref() {
                "p" | "h" | "tr" => text.push('\n'),
                "tc" | "table-cell" => text.push('\t'),
                _ => {}
            },
            Ok(Event::Empty(tag)) if matches!(tag.local_name().as_ref(), "br" | "tab" | "line-break") => text.push(' '),
            Ok(Event::Eof) | Err(_) => return,
            _ => {}
        }
    }
}

pub fn too_large() -> laravel::Error {
    laravel::abort_with(413, lang::get!("The file is larger than 50 MB."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_does_not_decide_what_a_file_is() {
        assert_eq!(recognize("photo.png", Some("text/html")).0, FileKind::Other);
        assert_eq!(recognize("page.html", None).1, "text/plain; charset=utf-8");
        assert_eq!(recognize("report.xlsx", Some("application/zip")).0, FileKind::Sheet);
        assert_eq!(recognize("photo", Some("image/png")).0, FileKind::Image);
    }

    #[test]
    fn only_a_picture_without_holes_becomes_jpeg() {
        let png = |alpha: u8| {
            let mut made = Cursor::new(Vec::new());
            image::RgbaImage::from_pixel(8, 8, image::Rgba([200, 120, 40, alpha]))
                .write_to(&mut made, image::ImageFormat::Png)
                .unwrap();
            made.into_inner()
        };

        let made = opaque_jpeg(&png(255)).unwrap();
        assert_eq!(image::guess_format(&made).unwrap(), image::ImageFormat::Jpeg);
        assert!(opaque_jpeg(&png(120)).is_none());
    }

    #[test]
    fn rows_of_a_table_keep_their_numbers() {
        let mut book = rust_xlsxwriter::Workbook::new();
        let sheet = book.add_worksheet().set_name("Stock").unwrap();
        sheet.write(1, 0, "Mugs").unwrap();
        sheet.write(1, 1, 64).unwrap();
        let read = read(FileKind::Sheet, "stock.xlsx", &book.save_to_buffer().unwrap());

        assert_eq!(read.text.as_deref(), Some("[sheet Stock]\n2\tMugs\t64\n"));
    }

    #[test]
    fn a_book_that_lies_about_its_size_is_not_opened() {
        use std::io::Write;

        let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
        archive
            .start_file("xl/sharedStrings.xml", zip::write::SimpleFileOptions::default())
            .unwrap();
        let blank = vec![0; 1024 * 1024];
        for _ in 0..=MAX_UNPACKED / blank.len() as u64 {
            archive.write_all(&blank).unwrap();
        }
        let mut bytes = archive.finish().unwrap().into_inner();
        let list = bytes.windows(4).rposition(|sign| sign == b"PK\x01\x02").unwrap();
        bytes[list + 24..list + 28].copy_from_slice(&100_u32.to_le_bytes());

        assert_eq!(read_sheet("book.xlsx", &bytes), (None, None));
    }

    #[test]
    fn a_word_file_gives_its_text() {
        let mut bytes = Cursor::new(Vec::new());
        docx_rs::Docx::new()
            .add_paragraph(docx_rs::Paragraph::new().add_run(docx_rs::Run::new().add_text("Ткань & нитки")))
            .build()
            .pack(&mut bytes)
            .unwrap();

        assert_eq!(read_office(bytes.get_ref()).unwrap().trim(), "Ткань & нитки");
    }
}
