use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::str as text;
use serde_json::{Value, json};

use crate::actions::artifacts::{self, Artifact, ArtifactKind, Author};
use crate::actions::exports;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

// The page of a stranger or of a model runs apart from our site: it has no address of ours, no cookies and no network.
const SANDBOX: &str = "sandbox allow-scripts allow-forms allow-modals; default-src 'none'; \
     script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; \
     media-src data: blob:; form-action 'none'; frame-ancestors 'self'";
const INSPECTOR: &str = include_str!("inspector.html");

#[laravel::query]
pub struct Shown {
    version: Option<i64>,
    /// Let the page around it point at elements.
    #[default]
    edit: bool,
}

#[laravel::query]
pub struct Wanted {
    version: Option<i64>,
    #[default]
    pub format: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewVersion {
    #[validate(required, max_length(2_000_000))]
    content: String,
    #[validate(max_length(200))]
    note: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ArtifactPatch {
    #[validate(max_length(120))]
    title: Option<String>,
    starred: Option<bool>,
    #[validate(one_of(["private", "workspace", "link"]))]
    access: Option<String>,
}

async fn described(artifact: Artifact) -> laravel::Result<Value> {
    // What the author took out of an older version stays with the author and the people of the chat.
    let versions = if artifact.mine || artifact.chat_uid.is_some() {
        artifacts::versions(artifact.id).await?
    } else {
        Vec::new()
    };

    Ok(json!({ "artifact": artifact, "versions": versions }))
}

pub async fn open(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let found = artifacts::find(&user, &seat, &uid, None).await?;

    Ok(inertia::render(
        "Artifact",
        props! { opened => described(found).await? },
    ))
}

pub async fn show(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(shown): Query<Shown>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(
        described(artifacts::find(&user, &seat, &uid, shown.version).await?).await?,
    ))
}

pub async fn raw(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(shown): Query<Shown>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;

    Ok(sandboxed(
        artifacts::find(&user, &seat, &uid, shown.version).await?,
        shown.edit,
    ))
}

pub fn sandboxed(artifact: Artifact, edit: bool) -> Response {
    let mut html = match artifact.kind {
        ArtifactKind::Page => artifact.content,
        _ => format!(
            "<!doctype html><style>html,body{{margin:0;height:100%}}svg{{display:block;margin:auto;max-width:100%;max-height:100%}}</style>{}",
            artifact.content
        ),
    };
    let mut policy = SANDBOX.to_owned();
    if edit {
        // Scripts of the page rest while it is edited, so what they draw is not saved into it.
        let nonce = text::random(24);
        html.push_str(&INSPECTOR.replace("NONCE", &nonce));
        policy = policy.replace(
            "script-src 'unsafe-inline' 'unsafe-eval'",
            &format!("script-src 'nonce-{nonce}'"),
        );
    }

    html.into_response().with_headers([
        ("content-type", "text/html; charset=utf-8"),
        ("content-security-policy", policy.as_str()),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cache-control", "private, no-store"),
    ])
}

pub async fn download(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(wanted): Query<Wanted>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;

    export(
        artifacts::find(&user, &seat, &uid, wanted.version).await?,
        &wanted.format,
    )
    .await
}

pub async fn export(artifact: Artifact, format: &str) -> laravel::Result<Response> {
    let Artifact {
        kind, title, content, ..
    } = artifact;
    let (bytes, ending) = match (kind, format) {
        (ArtifactKind::Sheet, "json") => (content.into_bytes(), "json"),
        (ArtifactKind::Sheet, _) => (exports::xlsx(&content)?, "xlsx"),
        (ArtifactKind::Document, "docx") => (exports::docx(&content)?, "docx"),
        (ArtifactKind::Document, "pdf") => (exports::pdf(content).await?, "pdf"),
        (ArtifactKind::Document, _) => (content.into_bytes(), "md"),
        (ArtifactKind::Page, _) => (content.into_bytes(), "html"),
        (ArtifactKind::Drawing, _) => (content.into_bytes(), "svg"),
        (ArtifactKind::Diagram, _) => (content.into_bytes(), "mmd"),
        (ArtifactKind::Code, _) => (content.into_bytes(), if title.contains('.') { "" } else { "txt" }),
    };

    Ok(exports::attachment(bytes, &title, ending))
}

pub async fn store(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<NewVersion>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let found = artifacts::find(&user, &seat, &uid, None).await?;
    if found.kind == ArtifactKind::Sheet {
        exports::read_sheets(&form.content)?;
    }
    let author = Author {
        name: &user.name,
        message_id: None,
    };
    artifacts::save(&found, &form.content, form.note.as_deref().unwrap_or_default(), author).await?;

    Ok(Json(described(artifacts::find(&user, &seat, &uid, None).await?).await?))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(patch): Valid<ArtifactPatch>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let user_id = user.id;
    laravel::abort_unless(artifacts::find(&user, &seat, &uid, None).await?.mine, 404)?;
    let title = patch.title.as_deref().map(str::trim).filter(|title| !title.is_empty());
    // Closing the link forgets its address, so an old copy of it never opens again.
    let token = text::random(32);

    let changed = db::query!(
        "UPDATE artifacts SET title = coalesce({title}, title), starred = coalesce({patch.starred}, starred),
           access = coalesce({patch.access}, access),
           token = CASE coalesce({patch.access}, access) WHEN 'link' THEN coalesce(token, {token}) END
         WHERE uid = {uid} AND user_id = {user_id} AND deleted_at IS NULL"
    )
    .update()
    .await?;
    laravel::abort_if(changed == 0, 404)?;

    Ok(Json(described(artifacts::find(&user, &seat, &uid, None).await?).await?))
}

pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    laravel::abort_unless(artifacts::find(&user, &seat, &uid, None).await?.mine, 404)?;
    let (user_id, now) = (user.id, now_ms());

    let changed = db::query!(
        "UPDATE artifacts SET deleted_at = {now}, access = 'private', token = NULL
         WHERE uid = {uid} AND user_id = {user_id} AND deleted_at IS NULL"
    )
    .update()
    .await?;
    laravel::abort_if(changed == 0, 404)?;

    Ok(StatusCode::NO_CONTENT)
}
