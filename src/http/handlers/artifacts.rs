use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::str as text;
use regex::Regex;
use serde_json::{Value, json};

use crate::actions::artifacts::{self, Artifact, ArtifactKind, Author};
use crate::actions::brands::Brand;
use crate::actions::{exports, plans};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

// The page of a stranger or of a model runs apart from our site: it has no address of ours, no cookies and no network
// but our own fonts.
const SANDBOX: &str = "sandbox allow-scripts allow-forms allow-modals; default-src 'none'; \
     script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline' FONTS; img-src data: blob:; font-src data: FONTS; \
     media-src data: blob:; form-action 'none'; frame-ancestors 'self'";
const INSPECTOR: &str = include_str!("inspector.html");
const PRINTER: &str = include_str!("printer.html");
// In some browsers a page inside a page cannot print, so it asks the page around it for a tab of its own.
const ASKS_TO_PRINT: &str =
    "<script>if (parent !== window) window.print = () => parent.postMessage({ type: 'print' }, '*');</script>";

#[laravel::query]
pub struct Shown {
    version: Option<i64>,
    /// Let the page around it point at elements.
    #[default]
    edit: bool,
    /// Open in a tab of its own and ask to print.
    #[default]
    print: bool,
}

#[laravel::query]
pub struct Paper {
    #[default]
    pub print: bool,
}

pub enum Purpose {
    Look,
    Edit,
    Print,
}

impl Purpose {
    pub fn look_or_print(print: bool) -> Self {
        if print { Self::Print } else { Self::Look }
    }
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
pub struct CountedSheet {
    version: i64,
    counted: Value,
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

async fn described(artifact: Artifact, user: &User) -> laravel::Result<Value> {
    // What the author took out of an older version stays with the author and the people of the chat.
    let versions = if artifact.mine || artifact.chat_uid.is_some() {
        artifacts::versions(artifact.id).await?
    } else {
        Vec::new()
    };

    let comments = artifacts::comments(&artifact, user).await?;
    let brand = Brand::of(artifact.workspace_id).await?;

    Ok(json!({ "artifact": artifact, "versions": versions, "comments": comments, "brand": brand.colors() }))
}

pub async fn open(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let found = artifacts::find(&user, &seat, &uid, None).await?;

    Ok(inertia::render(
        "Artifact",
        props! { opened => described(found, &user).await? },
    ))
}

pub async fn show(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(shown): Query<Shown>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(
        described(artifacts::find(&user, &seat, &uid, shown.version).await?, &user).await?,
    ))
}

pub async fn raw(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(shown): Query<Shown>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;

    let purpose = if shown.edit {
        Purpose::Edit
    } else {
        Purpose::look_or_print(shown.print)
    };

    sandboxed(artifacts::find(&user, &seat, &uid, shown.version).await?, purpose).await
}

pub async fn sandboxed(artifact: Artifact, purpose: Purpose) -> laravel::Result<Response> {
    let mut html = artifacts::dressed(&artifact).await?;
    if artifact.kind != ArtifactKind::Page {
        html = format!(
            "<!doctype html><link rel=\"stylesheet\" href=\"{fonts}all.css\"><style>html,body{{margin:0;height:100%}}svg{{display:block;margin:auto;max-width:100%;max-height:100%}}</style>{html}",
            fonts = artifacts::fonts_address()
        );
    }
    let mut policy = SANDBOX.replace("FONTS", &artifacts::fonts_address());
    match purpose {
        Purpose::Edit => {
            // Scripts of the page rest while it is edited, so what they draw is not saved into it.
            let nonce = text::random(24);
            html.push_str(&INSPECTOR.replace("NONCE", &nonce));
            policy = policy.replace(
                "script-src 'unsafe-inline' 'unsafe-eval'",
                &format!("script-src 'nonce-{nonce}'"),
            );
        }
        Purpose::Print => put_first(&mut html, PRINTER),
        Purpose::Look => put_first(&mut html, ASKS_TO_PRINT),
    }

    Ok(html.into_response().with_headers([
        ("content-type", "text/html; charset=utf-8"),
        ("content-security-policy", policy.as_str()),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cache-control", "private, no-store"),
    ]))
}

/// Before the scripts of the page, which may print or keep the button for it at once.
fn put_first(html: &mut String, script: &str) {
    let doctype = Regex::new(r"(?i)<!doctype[^>]*>").unwrap();
    let start = doctype.find(html).map_or(0, |found| found.end());
    html.insert_str(start, script);
}

pub async fn download(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(wanted): Query<Wanted>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let found = artifacts::find(&user, &seat, &uid, wanted.version).await?;
    if found.kind == ArtifactKind::Page && wanted.format == "pdf" {
        return Ok(exports::attachment(
            exports::on_paper(&found).await?,
            &found.title,
            "pdf",
        ));
    }

    export(found, &wanted.format).await
}

/// A table with the results its page has counted, for the programs that only show a file.
pub async fn download_counted(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<CountedSheet>,
) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let found = artifacts::find(&user, &seat, &uid, Some(form.version)).await?;
    laravel::abort_unless(found.kind == ArtifactKind::Sheet, 422)?;
    let counted: exports::Counted = serde_json::from_value(form.counted).ok().or_abort(422)?;

    Ok(exports::attachment(
        exports::xlsx(found.content, counted).await?,
        &found.title,
        "xlsx",
    ))
}

pub async fn export(artifact: Artifact, format: &str) -> laravel::Result<Response> {
    let (bytes, ending) = exports::artifact(&artifact, format).await?;

    Ok(exports::attachment(bytes, &artifact.title, ending))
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
    let content = artifacts::undressed(form.content, &found).await?;
    let author = Author {
        name: &user.name,
        message_id: None,
    };
    artifacts::save(&found, &content, form.note.as_deref().unwrap_or_default(), author).await?;

    Ok(Json(
        described(artifacts::find(&user, &seat, &uid, None).await?, &user).await?,
    ))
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

    Ok(Json(
        described(artifacts::find(&user, &seat, &uid, None).await?, &user).await?,
    ))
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

pub async fn restore(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    turn::write(async |_| {
        let restored = db::query!(
            "UPDATE artifacts SET deleted_at = NULL
             WHERE uid = {uid} AND user_id = {user_id} AND workspace_id = {workspace_id}"
        )
        .update()
        .await?;
        laravel::abort_if(restored == 0, 404)?;

        plans::check_space(user_id, 0).await
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
