//! What a browser needs to install the site as an app.

use laravel::lang;
use laravel::prelude::*;
use laravel::view::View;
use serde_json::json;

const FILE_TYPES: [(&str, &[&str]); 11] = [
    ("image/*", &[".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic"]),
    ("application/pdf", &[".pdf"]),
    ("text/plain", &[".txt", ".log"]),
    ("text/markdown", &[".md"]),
    ("text/csv", &[".csv"]),
    ("text/html", &[".html", ".htm"]),
    ("application/json", &[".json"]),
    (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        &[".docx"],
    ),
    (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        &[".xlsx"],
    ),
    (
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        &[".pptx"],
    ),
    ("audio/*", &[".mp3", ".wav", ".m4a", ".ogg"]),
];

pub async fn manifest() -> impl IntoResponse {
    let name = laravel::config().app.name.clone();
    let icon = |file: &str, size: &str, purpose: &str| json!({ "src": format!("/icons/{file}.png"), "sizes": size, "type": "image/png", "purpose": purpose });
    let shortcut = |name: String, url: &str, file: &str| json!({ "name": name, "url": url, "icons": [icon(file, "96x96", "any")] });
    let accepted: Vec<&str> = FILE_TYPES
        .iter()
        .flat_map(|(kind, endings)| std::iter::once(*kind).chain(endings.iter().copied()))
        .chain(["video/*"])
        .collect();
    let opened: serde_json::Map<_, _> = FILE_TYPES
        .iter()
        .map(|(kind, endings)| ((*kind).to_owned(), json!(endings)))
        .collect();

    let manifest = json!({
        "id": "/",
        "name": name,
        "short_name": name,
        "description": lang::get!("Ask, compare answers, make documents and pages, hand over the work that repeats."),
        "lang": lang::locale(),
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "background_color": "#ffffff",
        "theme_color": "#ffffff",
        "categories": ["productivity", "utilities"],
        "icons": [
            icon("192", "192x192", "any"),
            icon("512", "512x512", "any"),
            icon("maskable-192", "192x192", "maskable"),
            icon("maskable-512", "512x512", "maskable"),
            icon("badge", "96x96", "monochrome"),
        ],
        "screenshots": [
            { "src": "/icons/screen-wide.png", "sizes": "1440x900", "type": "image/png", "form_factor": "wide" },
            { "src": "/icons/screen-phone.png", "sizes": "1170x2532", "type": "image/png", "form_factor": "narrow" },
        ],
        "shortcuts": [
            shortcut(lang::get!("New chat").to_string(), "/", "new"),
            shortcut(lang::get!("Recurring tasks").to_string(), "/loops", "loops"),
            shortcut(lang::get!("Library").to_string(), "/library", "library"),
        ],
        "share_target": {
            "action": "/share",
            "method": "POST",
            "enctype": "multipart/form-data",
            "params": { "title": "title", "text": "text", "url": "url", "files": [{ "name": "files", "accept": accepted }] },
        },
        "file_handlers": [{ "action": "/", "accept": opened }],
    });

    ([("content-type", "application/manifest+json")], manifest.to_string())
}

/// The worker of the browser saves this page and shows it when nothing else can be shown.
pub async fn offline() -> View {
    view(
        "offline",
        data! {
            locale => lang::locale(),
            title => lang::get!("No connection").to_string(),
            about => lang::get!("This page is not saved on the device. The chats you opened before can still be read.").to_string(),
            again => lang::get!("Try again").to_string(),
            home => lang::get!("To the saved chats").to_string(),
        },
    )
}
