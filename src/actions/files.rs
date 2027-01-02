use std::io::{Cursor, Read};
use std::time::{Duration, Instant};

use base64::prelude::{BASE64_STANDARD, Engine};
use calamine::Reader;
use hayro::hayro_interpret::InterpreterSettings;
use hayro::hayro_syntax::Pdf;
use hayro::hayro_syntax::page::Page;
use image::metadata::Orientation;
use laravel::ai::Attachment;
use laravel::prelude::*;
use laravel::{db, lang, storage, str};
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;
use tokio::task::spawn_blocking;

use crate::actions::{answers, plans};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::jobs::Job;
use crate::support::turn;

pub const MAX_BYTES: u64 = 50 * 1024 * 1024;
const MAX_TEXT: usize = 4_000_000;
const MAX_UNPACKED: u64 = 64 * 1024 * 1024;
// The widest run of empty cells written out.
const MAX_GAP: u32 = 50;
/// Scanned pages of one file that a model gets as pictures.
const MOST_SCANS: usize = 10;
/// Half of what a job has, so the pages drawn by then are not lost.
const DRAW_IN: Duration = Duration::from_secs(10);
const SCAN_SIDE: f32 = 1600.0;
// The largest photo of an iPhone has 48 megapixels.
const MOST_PIXELS: u64 = 50_000_000;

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
    /// It was put into a question at once and never into the library.
    pub with_question: bool,
    /// It comes from a chat of another person. Until that chat is copied whole the file lies in the trash, so a copy that
    /// was cut off leaves nothing behind.
    pub taken: bool,
    /// The money for it is spent, so a room that filled up meanwhile does not lose it. The one who makes it asks for
    /// room before the money goes.
    pub paid: bool,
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

async fn row_of(uid: &str) -> laravel::Result<Option<i64>> {
    db::query!("SELECT id FROM files WHERE uid = {uid}")
        .scalar::<i64>()
        .await
}

pub async fn store(
    user: &User,
    seat: &Seat,
    name: &str,
    detected: Option<&str>,
    bytes: Vec<u8>,
    from: Origin,
) -> laravel::Result<StoredFile> {
    let (bytes, name, detected) = match open_heic(&bytes).await? {
        Some(made) => (made, jpeg_name(name), Some("image/jpeg")),
        None => (bytes, name.to_owned(), detected),
    };
    let (mut kind, mut mime) = recognize(&name, detected);
    if kind == FileKind::Text && (bytes.contains(&0) || std::str::from_utf8(&bytes).is_err()) {
        (kind, mime) = (FileKind::Other, "application/octet-stream".to_owned());
    }
    let size = i64::try_from(bytes.len())?;
    if !from.paid {
        plans::check_space(user.id, size).await?;
    }
    let uid = str::ulid().to_string().to_lowercase();
    let name: String = name.chars().filter(|letter| *letter != '\0').take(200).collect();
    let read = if matches!(kind, FileKind::Pdf | FileKind::Sheet | FileKind::Document) {
        storage::put(&path(&uid), bytes).await?;
        let mut read = read_aside(kind, &name, stored(&uid)).await?;
        if kind == FileKind::Pdf {
            let scans = keep_scans(&uid, read.blank.take()).await?;
            read.note = scans.note().or(read.note);
        }

        read
    } else {
        // The bytes go to the reader and come back, as a copy of them would take as much memory again.
        let label = name.clone();
        let (read, bytes) = spawn_blocking(move || {
            let read = std::panic::catch_unwind(|| read(kind, &label, &bytes)).unwrap_or_default();
            (read, bytes)
        })
        .await?;
        storage::put(&path(&uid), bytes).await?;
        read
    };
    let (width, height) = read.size.unzip();
    let (text, note, now) = (read.text.map(|text| text.replace('\0', "")), read.note, now_ms());
    let origin = match (&from.prompt, from.edited) {
        (_, true) => "edited",
        (Some(_), _) => "generated",
        _ => "upload",
    };
    let (workspace_id, user_id) = (seat.workspace_id, user.id);

    let deleted_at = from.taken.then_some(now);
    // A made picture or song is paid for, so a busy database does not lose it.
    let since = Instant::now();
    let kept = loop {
        let kept = turn::write(async |_| {
            // A commit whose reply was lost may have kept the row.
            if let Some(id) = row_of(&uid).await? {
                return Ok(id);
            }
            if !from.paid {
                plans::check_space(user_id, size).await?;
            }

            db::query!(
                "INSERT INTO files (uid, workspace_id, user_id, chat_id, parent_id, name, mime, kind, origin, bytes, width, height,
                   prompt, model_name, text, note, with_question, taken, deleted_at, created_at)
                 VALUES ({uid}, {workspace_id}, {user_id}, coalesce({from.chat_id}, (SELECT p.chat_id FROM files p
                     JOIN chats c ON c.id = p.chat_id AND c.temporary WHERE p.id = {from.parent_id})), {from.parent_id}, {name}, {mime}, {kind}, {origin}, {size},
                   {width}, {height}, {from.prompt}, {from.model_name}, {text}, {note}, {from.with_question}, {from.taken}, {deleted_at}, {now}) RETURNING id"
            )
            .insert_returning_id()
            .await?
            .or_abort(500)
        })
        .await;
        match kept {
            Ok(id) => break Ok(id),
            Err(error) => {
                if let Err(error) = answers::wait_out(error, since).await {
                    break Err(error);
                }
            }
        }
    };
    let id = match kept {
        Ok(id) => id,
        Err(error) => {
            // Bytes without a row do no harm, a row without its bytes does.
            if matches!(row_of(&uid).await, Ok(None)) {
                erase_bytes(&uid).await?;
            }
            return Err(error);
        }
    };

    let file = StoredFile {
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
    };
    if file.origin != "generated" {
        smaller(&file, Copy::Model).await?;
    }

    Ok(file)
}

/// Browsers and models do not open the photos of an iPhone, so they are kept as JPEG.
async fn open_heic(bytes: &[u8]) -> laravel::Result<Option<Vec<u8>>> {
    if !is_heic(bytes) {
        return Ok(None);
    }
    let _room = UNPACKING.acquire().await?;
    let bytes = bytes.to_vec();

    Ok(spawn_blocking(move || std::panic::catch_unwind(|| heic_to_jpeg(&bytes)).ok().flatten()).await?)
}

fn is_heic(bytes: &[u8]) -> bool {
    bytes.get(4..8) == Some(b"ftyp")
        && matches!(
            bytes.get(8..12),
            Some(b"heic" | b"heix" | b"heim" | b"heis" | b"hevc" | b"hevx" | b"mif1" | b"msf1")
        )
}

fn heic_to_jpeg(bytes: &[u8]) -> Option<Vec<u8>> {
    let about = heif_oxide::read_metadata(bytes).ok()?;
    if u64::from(about.width) * u64::from(about.height) > MOST_PIXELS {
        return None;
    }
    let photo = heif_oxide::decode_bytes(bytes).ok()?;
    let (width, height) = (photo.width, photo.height);
    let pixels = match photo.pixels {
        heif_oxide::Pixels::Rgb8(pixels) => pixels,
        _ => photo
            .to_rgba8()
            .as_chunks::<4>()
            .0
            .iter()
            .flat_map(|pixel| [pixel[0], pixel[1], pixel[2]])
            .collect(),
    };

    let mut made = Cursor::new(Vec::new());
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut made, 90)
        .encode(&pixels, width, height, image::ExtendedColorType::Rgb8)
        .ok()?;

    Some(made.into_inner())
}

fn jpeg_name(name: &str) -> String {
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);

    format!("{stem}.jpg")
}

/// How much of a file goes to the model at once. It asks for the rest.
pub const SHOWN_CHARS: usize = 60_000;

/// True when a person has put this file into the chat itself.
pub async fn is_in_chat(chat_id: i64, uid: &str) -> laravel::Result<bool> {
    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM files f JOIN message_files mf ON mf.file_id = f.id
           JOIN messages m ON m.id = mf.message_id WHERE f.uid = {uid} AND m.chat_id = {chat_id} AND m.role = 'user')"
    )
    .scalar::<bool>()
    .await?;

    Ok(found == Some(true))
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

pub async fn discard(id: i64) -> laravel::Result<()> {
    let now = now_ms();
    db::query!("UPDATE files SET deleted_at = {now} WHERE id = {id} AND deleted_at IS NULL")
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
    erase_bytes(uid).await?;
    db::query!("DELETE FROM files WHERE uid = {uid}").delete().await?;

    Ok(())
}

async fn erase_bytes(uid: &str) -> laravel::Result<()> {
    storage::delete(&path(uid)).await?;
    for copy in [Copy::Preview, Copy::Page, Copy::Model] {
        storage::delete(&copy.path(uid)).await?;
    }
    for place in 0..MOST_SCANS {
        storage::delete(&scan_path(uid, place)).await?;
    }

    Ok(())
}

fn scan_path(uid: &str, place: usize) -> String {
    format!("{}.scan{place}", path(uid))
}

/// The pictures a model gets for this file: the photo itself or the scanned pages.
pub async fn pictures(file: &StoredFile) -> laravel::Result<Vec<Attachment>> {
    if file.kind == FileKind::Image {
        let light = Copy::Model.path(&file.uid);
        let picture = if storage::exists(&light).await? {
            Attachment::from_storage(light).content_type("image/jpeg")
        } else {
            Attachment::from_storage(file.path()).content_type(&file.mime)
        };

        return Ok(vec![picture.name(&file.name)]);
    }

    Ok(Scans::of(file)
        .shown
        .iter()
        .enumerate()
        .map(|(place, page)| {
            Attachment::from_storage(scan_path(&file.uid, place))
                .content_type("image/jpeg")
                .name(format!("page-{page}.jpg"))
        })
        .collect())
}

/// Pages of a PDF without text, by their numbers: those a model gets as pictures and those nobody read.
#[derive(Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Scans {
    pub shown: Vec<usize>,
    pub unread: Vec<usize>,
}

impl Scans {
    pub fn of(file: &StoredFile) -> Self {
        file.note.as_deref().map(Self::parse).unwrap_or_default()
    }

    fn parse(note: &str) -> Self {
        let numbers = |list: &str| list.split(',').filter_map(|number| number.parse().ok()).collect();

        note.split(';').fold(Self::default(), |mut scans, part| {
            match part.split_once(':') {
                Some(("pages_as_pictures", list)) => scans.shown = numbers(list),
                Some(("pages_without_text", list)) => scans.unread = numbers(list),
                _ => {}
            }

            scans
        })
    }

    fn note(&self) -> Option<String> {
        let part = |name: &str, pages: &[usize]| (!pages.is_empty()).then(|| format!("{name}:{}", listed(pages)));
        let parts: Vec<String> = [
            part("pages_as_pictures", &self.shown),
            part("pages_without_text", &self.unread),
        ]
        .into_iter()
        .flatten()
        .collect();

        (!parts.is_empty()).then(|| parts.join(";"))
    }
}

pub fn listed(pages: &[usize]) -> String {
    pages.iter().map(ToString::to_string).collect::<Vec<_>>().join(",")
}

/// A smaller copy of a picture.
#[derive(Clone, Copy)]
enum Copy {
    Preview,
    Page,
    Model,
}

impl Copy {
    fn side(self) -> u32 {
        match self {
            Self::Preview => 720,
            Self::Page => 1600,
            Self::Model => 2048,
        }
    }

    fn path(self, uid: &str) -> String {
        let ending = match self {
            Self::Preview => "preview",
            Self::Page => "page",
            Self::Model => "model",
        };

        format!("{}.{ending}", path(uid))
    }
}

const MOST_SIDE: u32 = 16_000;

/// Unpacked pictures are large, so only one is held in memory at once.
pub static UNPACKING: Semaphore = Semaphore::const_new(1);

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
    let Some(made) = spawn_blocking(move || shrink(&bytes, copy)).await? else {
        return Ok(file.path());
    };
    storage::put(&path, made).await?;

    Ok(path)
}

pub fn unpack(bytes: &[u8]) -> Option<image::DynamicImage> {
    let (mut picture, turn) = unpack_unturned(bytes)?;
    picture.apply_orientation(turn);

    Some(picture)
}

fn unpack_unturned(bytes: &[u8]) -> Option<(image::DynamicImage, Orientation)> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MOST_SIDE);
    limits.max_image_height = Some(MOST_SIDE);
    limits.max_alloc = Some(MOST_PIXELS * 3 + 16 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().ok()?;
    let turn = image::ImageDecoder::orientation(&mut decoder).ok()?;

    Some((image::DynamicImage::from_decoder(decoder).ok()?, turn))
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

fn shrink(bytes: &[u8], copy: Copy) -> Option<Vec<u8>> {
    let (picture, turn) = unpack_unturned(bytes)?;
    if matches!(copy, Copy::Model) && picture.color().has_alpha() {
        return None;
    }
    let (wide, tall) = match copy {
        Copy::Model => (copy.side(), copy.side()),
        _ => (copy.side(), copy.side() * 2),
    };
    // Turning needs a second picture in memory, so the small one is turned.
    let mut picture = match turn {
        Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH => {
            picture.thumbnail(tall, wide)
        }
        _ => picture.thumbnail(wide, tall),
    };
    picture.apply_orientation(turn);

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

#[derive(Default, Serialize, Deserialize)]
pub struct Contents {
    text: Option<String>,
    note: Option<String>,
    size: Option<(i64, i64)>,
    /// Pages of a PDF without text. Nothing means that the text could not be looked for.
    blank: Option<Vec<usize>>,
}

#[derive(Serialize, Deserialize)]
struct Drawn {
    scans: Scans,
    /// JPEG in base64.
    pictures: Vec<String>,
}

async fn stored(uid: &str) -> laravel::Result<Vec<u8>> {
    Ok(storage::get_with_limit(&path(uid), MAX_BYTES).await?.to_vec())
}

async fn read_aside(
    kind: FileKind,
    name: &str,
    bytes: impl Future<Output = laravel::Result<Vec<u8>>>,
) -> laravel::Result<Contents> {
    let name = name.to_owned();

    Ok(match (Job::Read { kind, name }).run(bytes).await? {
        Some(read) => serde_json::from_slice(&read)?,
        None => Contents {
            note: Some("no_text".to_owned()),
            ..Contents::default()
        },
    })
}

/// Draws the pages without text, so that a model reads them with its eyes. A job of its own: a heavy picture must not take
/// the text away.
async fn keep_scans(uid: &str, blank: Option<Vec<usize>>) -> laravel::Result<Scans> {
    if blank.as_ref().is_some_and(Vec::is_empty) {
        return Ok(Scans::default());
    }
    let pages = blank
        .as_ref()
        .map(|blank| blank.iter().copied().take(MOST_SCANS).collect());
    let Some(drawn) = (Job::Scan { pages }).run(stored(uid)).await? else {
        return Ok(Scans {
            unread: blank.unwrap_or_default(),
            ..Scans::default()
        });
    };

    let Drawn { mut scans, pictures } = serde_json::from_slice(&drawn)?;
    scans.unread.extend(blank.into_iter().flatten().skip(MOST_SCANS));
    for (place, picture) in pictures.iter().enumerate() {
        storage::put(&scan_path(uid, place), BASE64_STANDARD.decode(picture)?).await?;
    }

    Ok(scans)
}

pub async fn words_of_pdf(bytes: Vec<u8>) -> laravel::Result<String> {
    let read = read_aside(FileKind::Pdf, "", async { Ok(bytes) }).await?;

    Ok(read.text.unwrap_or_default())
}

pub fn read(kind: FileKind, name: &str, bytes: &[u8]) -> Contents {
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
        FileKind::Pdf => {
            let (text, blank) = read_pdf(bytes);

            return Contents {
                note: text.is_none().then(|| "no_text".to_owned()),
                text: text.map(|text| cut(text, MAX_TEXT)),
                size: None,
                blank,
            };
        }
        FileKind::Sheet => read_sheet(name, bytes),
        FileKind::Document => (read_office(bytes), None),
        FileKind::Text => (String::from_utf8(bytes.to_vec()).ok(), None),
        _ => (None, None),
    };
    let unreadable = (kind != FileKind::Other || is_heic(bytes))
        && !matches!(kind, FileKind::Audio | FileKind::Video)
        && text.as_deref().is_none_or(|text| text.trim().is_empty());

    Contents {
        note: note.or_else(|| unreadable.then(|| "no_text".to_owned())),
        text: text
            .map(|text| cut(text, MAX_TEXT))
            .filter(|text| !text.trim().is_empty()),
        ..Contents::default()
    }
}

fn cut(mut text: String, most: usize) -> String {
    if text.len() > most {
        let end = (0..=most).rev().find(|at| text.is_char_boundary(*at)).unwrap_or(0);
        text.truncate(end);
    }

    text
}

/// The text and the numbers of the pages without any. No numbers mean that the text could not be looked for.
fn read_pdf(bytes: &[u8]) -> (Option<String>, Option<Vec<usize>>) {
    let Ok(pages) = pdf_extract::extract_text_from_mem_by_pages(bytes) else {
        return (None, None);
    };
    let blank: Vec<usize> = (1..=pages.len())
        .filter(|page| pages[page - 1].trim().is_empty())
        .collect();
    if blank.len() == pages.len() {
        return (None, Some(blank));
    }
    let text = pages
        .iter()
        .enumerate()
        .map(|(index, text)| format!("[page {}]\n{}\n", index + 1, text.trim()))
        .collect();

    (Some(text), Some(blank))
}

/// The work of the job: a PDF comes in, pictures of its pages go out.
pub fn draw_pages(bytes: Vec<u8>, pages: Option<Vec<usize>>) -> Result<Vec<u8>, String> {
    let began = Instant::now();
    let pdf = Pdf::new(bytes).map_err(|error| format!("{error:?}"))?;
    let pages = pages.unwrap_or_else(|| (1..=pdf.pages().len()).collect());
    let cache = hayro::RenderCache::new();
    let (mut pictures, mut scans) = (Vec::new(), Scans::default());
    for number in pages {
        let picture = pdf
            .pages()
            .get(number - 1)
            .filter(|_| pictures.len() < MOST_SCANS && began.elapsed() < DRAW_IN)
            .and_then(|page| draw_page(page, &cache));
        match picture {
            Some(picture) => {
                pictures.push(BASE64_STANDARD.encode(picture));
                scans.shown.push(number);
            }
            None => scans.unread.push(number),
        }
    }

    serde_json::to_vec(&Drawn { scans, pictures }).map_err(|error| error.to_string())
}

fn draw_page<'a>(page: &'a Page<'a>, cache: &hayro::RenderCache<'a>) -> Option<Vec<u8>> {
    let (width, height) = page.render_dimensions();
    let scale = SCAN_SIDE / width.max(height);
    if !scale.is_finite() || width * scale < 1.0 || height * scale < 1.0 {
        return None;
    }
    let settings = hayro::RenderSettings {
        x_scale: scale,
        y_scale: scale,
        bg_color: hayro::vello_cpu::color::palette::css::WHITE,
        ..Default::default()
    };
    let shown = hayro::render(page, cache, &InterpreterSettings::default(), &settings);
    let pixels: Vec<u8> = shown
        .data()
        .iter()
        .flat_map(|pixel| [pixel.r, pixel.g, pixel.b])
        .collect();
    let mut made = Cursor::new(Vec::new());
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut made, 82)
        .encode(
            &pixels,
            shown.width().into(),
            shown.height().into(),
            image::ExtendedColorType::Rgb8,
        )
        .ok()?;

    Some(made.into_inner())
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
        // Old .xls files are unpacked whole, so two distant cells may need more memory than a job has.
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
    fn pages_of_a_scan_are_told_apart() {
        let scans = Scans {
            shown: vec![1, 2],
            unread: vec![11],
        };
        assert_eq!(Scans::parse(&scans.note().unwrap()), scans);
        assert_eq!(Scans::parse("no_text"), Scans::default());
        assert_eq!(Scans::default().note(), None);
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
