use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::connections::{self, Added, Connection, NewConnection};
use crate::actions::connectors;
use crate::actions::{logos, offers};
use crate::models::{Role, Seat, User};
use crate::support::clock::now_ms;

#[derive(Serialize, db::FromRow)]
struct Done {
    tool: String,
    words: String,
    status: String,
    created_at: i64,
}

#[laravel::query]
pub struct Opened {
    open: Option<String>,
    problem: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ConnectionForm {
    #[validate(max_length(60))]
    name: Option<String>,
    #[validate(required, max_length(1000))]
    url: String,
    #[validate(max_length(40))]
    icon: Option<String>,
    #[validate(one_of(["oauth", "header", "none"]))]
    auth: Option<String>,
    #[validate(max_length(4000))]
    key: Option<String>,
    #[validate(max_length(100), regex(r"^[A-Za-z0-9-]*$"))]
    header: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewKey {
    #[validate(required, max_length(4000))]
    key: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ConnectionPatch {
    #[validate(max_length(60))]
    name: Option<String>,
    in_chats: Option<bool>,
    in_rooms: Option<bool>,
    in_loops: Option<bool>,
    shared: Option<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Permission {
    #[validate(required, max_length(200))]
    action: String,
    #[validate(one_of(["auto", "ask", "never"]))]
    permission: String,
}

async fn described(connection: &Connection, user_id: i64) -> laravel::Result<Value> {
    let id = connection.id;
    let calls: Vec<Done> = db::query!(
        "SELECT tool, words, status, created_at FROM connection_calls
         WHERE connection_id = {id} AND user_id = {user_id} ORDER BY id DESC LIMIT 8"
    )
    .select_as()
    .await?;

    Ok(json!({
        "connection": connection, "host": connections::host_of(&connection.url),
        "actions": connections::actions(id).await?, "calls": calls,
    }))
}

pub async fn index(user: Authenticated<User>, Query(opened): Query<Opened>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let items = connections::all(&user, &seat).await?;
    let open = opened
        .open
        .and_then(|uid| items.iter().find(|item| item.uid == uid))
        .cloned();
    let open = match open {
        Some(connection) => Some(described(&connection, user.id).await?),
        None => None,
    };

    Ok(inertia::render(
        "Connections",
        props! {
            items, open, problem => opened.problem,
            catalog => offers::open_to(&user).await?,
            may_share => seat.role != Role::Member,
        },
    ))
}

/// The connections a person can switch in a chat.
pub async fn list(user: Authenticated<User>) -> laravel::Result<Json<Vec<Connection>>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(connections::all(&user, &seat).await?))
}

/// Another site drew this picture, so opened by itself it may neither run nor load anything.
pub async fn logo(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Response> {
    let seat = Seat::of(&user).await?;
    let connection = connections::find(&user, &seat, &uid).await?;
    let logo = logos::of_site(&connection.url).await?.or_abort(404)?;

    Ok(logo.bytes()?.into_response().with_headers([
        ("content-type", logo.mime.as_str()),
        ("x-content-type-options", "nosniff"),
        (
            "content-security-policy",
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        ),
        ("cache-control", "private, max-age=86400"),
    ]))
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<ConnectionForm>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let filled = |text: Option<String>| text.map(|text| text.trim().to_owned()).filter(|text| !text.is_empty());
    let (key, header) = match form.auth.as_deref() {
        Some("oauth" | "none") => (None, None),
        _ => (filled(form.key), filled(form.header)),
    };
    if form.auth.as_deref() == Some("header") && key.is_none() {
        laravel::abort!(422, "{}", lang::get!("Fill in the value of the header."));
    }
    let added = connections::add(
        &user,
        &seat,
        NewConnection {
            name: form.name.as_deref().unwrap_or_default(),
            url: &form.url,
            icon: form.icon.as_deref().unwrap_or_default(),
            auth: form.auth.as_deref(),
            key: key.as_deref(),
            header: header.as_deref(),
        },
    )
    .await?;

    Ok(Json(match added {
        Added::Ready(uid) => json!({ "uid": uid }),
        Added::Login { uid, address } => json!({ "uid": uid, "login": address }),
    }))
}

pub async fn login(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let found = connections::mine(&user, &seat, &uid).await?;

    Ok(Json(
        json!({ "login": connectors::start_login(found.id, user.id, &found.url, None).await? }),
    ))
}

/// The service sends the person back here after they sign in.
pub async fn done(user: Authenticated<User>, request: Request) -> laravel::Result<Redirect> {
    let query = request.uri().query().unwrap_or_default().to_owned();
    let state = url::form_urlencoded::parse(query.as_bytes())
        .find(|(key, _)| key == "state")
        .map(|(_, value)| value.into_owned())
        .unwrap_or_default();
    let id = match connectors::finish_login(user.id, &state, &query).await {
        Ok(id) => id,
        Err(error) => {
            tracing::info!(%error, "sign-in to a service failed");

            return Ok(Redirect::to("/connections?problem=login"));
        }
    };

    let workspace_id = db::query!("SELECT workspace_id FROM connections WHERE id = {id}")
        .scalar::<i64>()
        .await?
        .or_abort(404)?;
    let seat = Seat::in_workspace(&user, workspace_id).await?;
    let found = connections::all(&user, &seat)
        .await?
        .into_iter()
        .find(|connection| connection.id == id)
        .or_abort(404)?;
    connections::check(&found).await?;

    Ok(Redirect::to(format!("/connections?open={}", found.uid)))
}

pub async fn identity() -> Json<Value> {
    Json(connectors::identity())
}

pub async fn check(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    connections::check(&connections::mine(&user, &seat, &uid).await?).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn replace_key(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<NewKey>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    connections::replace_key(&connections::mine(&user, &seat, &uid).await?, form.key.trim()).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(patch): Valid<ConnectionPatch>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let id = connections::mine(&user, &seat, &uid).await?.id;
    if patch.shared == Some(true) && seat.role == Role::Member {
        laravel::abort!(
            403,
            "{}",
            lang::get!("Only those who manage the workspace share connections with everyone.")
        );
    }
    let ConnectionPatch {
        name,
        in_chats,
        in_rooms,
        in_loops,
        shared,
    } = patch;
    let name = name.map(|name| name.trim().to_owned()).filter(|name| !name.is_empty());

    db::query!(
        "UPDATE connections SET name = coalesce({name}, name), in_chats = coalesce({in_chats}, in_chats),
           in_rooms = coalesce({in_rooms}, in_rooms), in_loops = coalesce({in_loops}, in_loops), shared = coalesce({shared}, shared)
         WHERE id = {id}"
    )
    .update()
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn permit(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<Permission>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let id = connections::mine(&user, &seat, &uid).await?.id;

    let changed = db::query!(
        "UPDATE connection_tools SET permission = {form.permission} WHERE connection_id = {id} AND name = {form.action}"
    )
    .update()
    .await?;
    laravel::abort_if(changed == 0, 404)?;

    Ok(StatusCode::NO_CONTENT)
}

/// The saved access is erased at once; only the name stays for old chats.
pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let (id, now) = (connections::mine(&user, &seat, &uid).await?.id, now_ms());

    db::query!(
        "UPDATE connections SET deleted_at = {now}, secret_cipher = NULL, shared = false, status = 'login' WHERE id = {id}"
    )
    .update()
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
