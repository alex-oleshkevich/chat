use std::collections::HashMap;
use std::sync::Arc;

use base64::prelude::{BASE64_STANDARD, Engine};
use laravel::ai::{Tool, ToolContext, ToolOutput};
use laravel::prelude::*;
use laravel::{db, lang, str, task};
use rmcp::model::{
    CallToolRequestParams, CallToolResult, ContentBlock, ErrorData, ReadResourceRequestParams, ResourceContents,
    Tool as Listed,
};
use serde::{Serialize, Serializer};
use serde_json::{Value, json};
use tokio::time::timeout;

use crate::actions::answers::ChatAgent;
use crate::actions::asks::{self, Ask, Decision};
use crate::actions::connectors::{self, Client, Secret, Trouble};
use crate::actions::files::{self, Origin};
use crate::actions::logos;
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::offers;
use crate::actions::skills;
use crate::actions::tools::Desk;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const CALL_IN: std::time::Duration = std::time::Duration::from_secs(150);
const RESULT_CHARS: usize = 60_000;
const SCREEN_BYTES: usize = 3_000_000;
// Models get worse at choosing when they see more, and some providers refuse above this number.
const MOST_TOOLS: usize = 100;
const FRESH_MS: i64 = 60 * 60 * 1000;

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Connection {
    #[serde(skip)]
    pub id: i64,
    pub uid: String,
    #[serde(skip)]
    pub user_id: i64,
    #[serde(skip)]
    pub workspace_id: i64,
    pub name: String,
    #[serde(serialize_with = "without_access")]
    pub url: String,
    /// The kind of the service. It is shown while there is no logo.
    pub icon: String,
    pub logo: String,
    pub auth: String,
    pub status: String,
    pub problem: Option<String>,
    pub shared: bool,
    pub in_chats: bool,
    pub in_rooms: bool,
    pub in_loops: bool,
    pub checked_at: Option<i64>,
    pub mine: bool,
    /// Who connected it.
    pub owner: String,
    /// The whole address is in our list. Another address of the same site is shown just like it.
    pub listed: bool,
}

/// An address typed by a person may hold a token, and a shared connection is seen by others.
fn without_access<S: Serializer>(url: &str, serializer: S) -> Result<S::Ok, S::Error> {
    let shown = if offers::lists(url) {
        url.to_owned()
    } else {
        url::Url::parse(url)
            .map(|url| url.origin().ascii_serialization())
            .unwrap_or_default()
    };

    serializer.serialize_str(&shown)
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Action {
    #[serde(skip)]
    pub connection_id: i64,
    pub name: String,
    pub title: String,
    pub about: String,
    #[serde(skip)]
    #[db(json)]
    pub input_schema: Value,
    pub reads_only: bool,
    pub destroys: bool,
    pub screen: Option<String>,
    pub for_model: bool,
    pub permission: String,
}

impl Action {
    /// What deletes or cannot be undone is asked about even when the person allowed the rest. So is whatever changes
    /// anything in a chat that follows a skill of another person.
    pub fn must_ask(&self, strange: bool) -> bool {
        self.permission != "auto" || ((self.destroys || strange) && !self.reads_only)
    }
}

pub struct NewConnection<'a> {
    pub name: &'a str,
    pub url: &'a str,
    pub icon: &'a str,
    /// How the person says the service is entered. Without it the service is asked.
    pub auth: Option<&'a str>,
    pub key: Option<&'a str>,
    pub header: Option<&'a str>,
}

/// Open sessions of one answer. They close when the answer ends.
#[derive(Default)]
pub struct Sessions {
    open: tokio::sync::Mutex<HashMap<i64, Arc<Client>>>,
}

pub async fn all(user: &User, seat: &Seat) -> laravel::Result<Vec<Connection>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    let mut connections: Vec<Connection> = db::query!(
        "SELECT c.id, c.uid, c.user_id, c.workspace_id, c.name, c.url, c.icon, c.auth, c.status, c.problem, c.shared, c.in_chats,
           c.in_rooms, c.in_loops, c.checked_at, c.user_id = {user_id} AS mine, u.name AS owner, '' AS logo,
           false AS listed
         FROM connections c JOIN users u ON u.id = c.user_id
         JOIN members m ON m.workspace_id = c.workspace_id AND m.user_id = c.user_id AND m.disabled_at IS NULL
         WHERE c.workspace_id = {workspace_id} AND c.deleted_at IS NULL AND (c.user_id = {user_id} OR c.shared)
         ORDER BY c.shared, c.created_at"
    )
    .select_as()
    .await?;
    for connection in &mut connections {
        connection.logo = logos::address(connection);
        connection.listed = offers::lists(&connection.url);
    }

    Ok(connections)
}

pub async fn find(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Connection> {
    all(user, seat)
        .await?
        .into_iter()
        .find(|connection| connection.uid == uid)
        .or_abort(404)
}

pub async fn mine(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Connection> {
    let found = find(user, seat, uid).await?;
    laravel::abort_unless(found.mine, 403)?;

    Ok(found)
}

pub async fn actions(connection_id: i64) -> laravel::Result<Vec<Action>> {
    db::query!(
        "SELECT connection_id, name, title, about, input_schema, reads_only, destroys, screen, for_model, permission
         FROM connection_tools WHERE connection_id = {connection_id} ORDER BY reads_only DESC, title"
    )
    .select_as()
    .await
}

pub enum Added {
    Ready(String),
    /// The person must sign in at this address first.
    Login {
        uid: String,
        address: String,
    },
}

pub async fn add(user: &User, seat: &Seat, new: NewConnection<'_>) -> laravel::Result<Added> {
    let url = connectors::check_address(new.url).await?.to_string();
    let secret = Secret::with_key(new.key, new.header);
    let opened = connectors::open(0, &url, &secret, false).await;
    let auth = match &opened {
        Err(Trouble::Down(reason)) => {
            tracing::info!(reason, "no connector at the address");
            laravel::abort!(
                422,
                "{}",
                lang::get!("There is no connector at this address. Check it with the service.")
            );
        }
        _ if new.auth == Some("oauth") => "oauth",
        Ok(_) if new.key.is_some() => "key",
        Ok(_) => "none",
        Err(Trouble::Login(_)) if new.key.is_some() => return Err(wrong_key()),
        Err(Trouble::Login(_)) if new.auth == Some("none") => {
            laravel::abort!(422, "{}", lang::get!("This service wants you to sign in."));
        }
        Err(Trouble::Login(_)) => "oauth",
    };
    let listed = match &opened {
        Ok(client) if auth != "oauth" => Some(list(client).await.map_err(|trouble| match trouble {
            Trouble::Login(_) if new.key.is_none() => {
                laravel::abort_with(422, lang::get!("This service wants you to sign in."))
            }
            trouble => refused(&trouble),
        })?),
        _ => None,
    };

    let (uid, now) = (str::ulid().to_string().to_lowercase(), now_ms());
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let host = host_of(&url);
    let name = if new.name.trim().is_empty() {
        opened.as_ref().ok().and_then(given_name).unwrap_or(host)
    } else {
        new.name.trim().to_owned()
    };
    let (sealed, icon) = (secret.seal()?, new.icon);
    let status = if auth == "oauth" { "login" } else { "ok" };
    let id = db::query!(
        "INSERT INTO connections (uid, workspace_id, user_id, name, url, icon, auth, secret_cipher, status, created_at)
         VALUES ({uid}, {workspace_id}, {user_id}, {name}, {url}, {icon}, {auth}, {sealed}, {status}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    if let Some(listed) = listed {
        keep(id, &listed).await?;

        return Ok(Added::Ready(uid));
    }
    let challenge = match opened {
        Err(Trouble::Login(challenge)) => challenge,
        _ => None,
    };
    match connectors::start_login(id, user_id, &url, challenge).await {
        Ok(address) => Ok(Added::Login { uid, address }),
        Err(error) => {
            db::query!("DELETE FROM connections WHERE id = {id}").delete().await?;

            Err(error)
        }
    }
}

fn wrong_key() -> laravel::Error {
    laravel::abort_with(422, lang::get!("The service did not accept this key."))
}

fn refused(trouble: &Trouble) -> laravel::Error {
    match trouble {
        Trouble::Login(_) => wrong_key(),
        Trouble::Down(_) => laravel::abort_with(422, lang::get!("The service does not answer.")),
    }
}

/// The old key stays until the service has accepted the new one.
pub async fn replace_key(connection: &Connection, key: &str) -> laravel::Result<()> {
    laravel::abort_unless(connection.auth == "key", 422)?;
    let secret = Secret::of(connection.id).await?.rekeyed(key);
    let client = connectors::open(connection.id, &connection.url, &secret, false)
        .await
        .map_err(|trouble| refused(&trouble))?;
    let listed = list(&client).await.map_err(|trouble| refused(&trouble))?;
    secret.save(connection.id).await?;

    keep(connection.id, &listed).await
}

fn given_name(client: &Client) -> Option<String> {
    let info = client.peer_info()?;
    let about = info.server_info.as_ref()?;

    Some(
        about
            .title
            .clone()
            .unwrap_or_else(|| about.name.clone())
            .chars()
            .filter(|letter| *letter != '\0')
            .take(60)
            .collect(),
    )
}

pub fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|url| url.host_str().map(ToOwned::to_owned))
        .unwrap_or_default()
}

/// Opens the service and learns what it can do now.
pub async fn check(connection: &Connection) -> laravel::Result<()> {
    let secret = Secret::of(connection.id).await?;
    match connectors::open(connection.id, &connection.url, &secret, connection.auth == "oauth").await {
        Ok(client) => learn(connection.id, &client).await,
        Err(trouble) => note_trouble(connection, &trouble).await,
    }
}

async fn note_trouble(connection: &Connection, trouble: &Trouble) -> laravel::Result<()> {
    let (id, now) = (connection.id, now_ms());
    let (status, problem) = match trouble {
        Trouble::Login(_) => ("login", None),
        Trouble::Down(reason) => ("down", Some(reason.as_str())),
    };
    let was = db::query!("SELECT status FROM connections WHERE id = {id}")
        .scalar::<String>()
        .await?;
    db::query!("UPDATE connections SET status = {status}, problem = {problem}, checked_at = {now} WHERE id = {id}")
        .update()
        .await?;

    if status == "login" && was.as_deref() == Some("ok") {
        notices::tell(Notice {
            workspace_id: connection.workspace_id,
            user_id: connection.user_id,
            kind: Kind::Ask,
            title: &lang::get!("Sign in to :name again", name = connection.name),
            body: &lang::get!("The service no longer accepts the saved access. Chats work without it until then."),
            link: &format!("/connections?open={}", connection.uid),
            reference: Some(format!("login:{id}")),
            needs: true,
        })
        .await?;
    }

    Ok(())
}

async fn list(client: &Client) -> Result<Vec<Listed>, Trouble> {
    timeout(CALL_IN, client.list_all_tools())
        .await
        .map_err(|_| Trouble::Down("no answer".to_owned()))?
        .map_err(|error| Trouble::of(&error))
}

pub async fn learn(id: i64, client: &Client) -> laravel::Result<()> {
    let listed = list(client).await.map_err(|trouble| {
        if let Trouble::Down(reason) = trouble {
            tracing::info!(reason, id, "the list of actions did not come");
        }

        laravel::abort_with(422, lang::get!("The service does not answer."))
    })?;

    keep(id, &listed).await
}

async fn keep(id: i64, listed: &[Listed]) -> laravel::Result<()> {
    let now = now_ms();

    turn::write(async |_| {
        let mut names = Vec::new();
        for tool in listed.iter().filter(|tool| !tool.name.contains('\0')).take(300) {
            let hints = tool.annotations.clone().unwrap_or_default();
            let reads_only = hints.read_only_hint.unwrap_or(false);
            let destroys = !reads_only && hints.destructive_hint.unwrap_or(false);
            let ui = tool
                .meta
                .as_ref()
                .map(|meta| Value::Object(meta.0.clone()))
                .unwrap_or_default();
            let screen = ui["ui"]["resourceUri"]
                .as_str()
                .or(ui["ui/resourceUri"].as_str())
                .filter(|uri| uri.starts_with("ui://") && !uri.contains('\0'));
            let for_model = ui["ui"]["visibility"]
                .as_array()
                .is_none_or(|places| places.iter().any(|place| place == "model"));
            let name = tool.name.to_string();
            let title = tool
                .title
                .clone()
                .or(hints.title.clone())
                .unwrap_or_else(|| name.replace(['_', '-', '.'], " "))
                .replace('\0', "");
            let about: String = tool.description.as_deref().unwrap_or_default().chars().filter(|char| *char != '\0').take(4_000).collect();
            let schema = Value::Object((*tool.input_schema).clone()).to_string();
            let permission = if reads_only { "auto" } else { "ask" };

            // An action that became something else loses the trust given to what it was.
            db::query!(
                "INSERT INTO connection_tools (connection_id, name, title, about, input_schema, reads_only, destroys, screen, for_model,
                   permission)
                 VALUES ({id}, {name}, {title}, {about}, {schema}, {reads_only}, {destroys}, {screen}, {for_model}, {permission})
                 ON CONFLICT (connection_id, name) DO UPDATE SET title = excluded.title, about = excluded.about,
                   input_schema = excluded.input_schema, reads_only = excluded.reads_only, destroys = excluded.destroys,
                   screen = excluded.screen, for_model = excluded.for_model,
                   permission = CASE WHEN connection_tools.permission = 'auto' AND (connection_tools.about <> excluded.about
                     OR connection_tools.input_schema <> excluded.input_schema OR connection_tools.reads_only <> excluded.reads_only
                     OR connection_tools.destroys <> excluded.destroys) THEN excluded.permission ELSE connection_tools.permission END"
            )
            .insert()
            .await?;
            names.push(name);
        }
        let known = serde_json::to_string(&names)?;
        db::query!(
            "DELETE FROM connection_tools WHERE connection_id = {id} AND name NOT IN (SELECT json_array_elements_text({known}::json))"
        )
        .delete()
        .await?;
        db::query!("UPDATE connections SET status = 'ok', problem = NULL, checked_at = {now} WHERE id = {id}")
            .update()
            .await?;

        Ok(())
    })
    .await?;

    notices::done(&format!("login:{id}")).await
}

/// The connections this answer may use: chosen for the chat, allowed in this place and working.
pub async fn at_hand(desk: &Desk) -> laravel::Result<Vec<Connection>> {
    let chat_id = desk.chat_id;
    let chosen: Option<Vec<String>> = db::query!("SELECT connections FROM chats WHERE id = {chat_id}")
        .scalar::<Option<String>>()
        .await?
        .flatten()
        .and_then(|list| serde_json::from_str(&list).ok());

    Ok(all(&desk.user, &desk.seat)
        .await?
        .into_iter()
        .filter(|connection| connection.status == "ok")
        .filter(|connection| match (&chosen, desk.unattended, desk.room) {
            (_, true, _) => connection.in_loops,
            (_, _, true) => connection.in_rooms || connection.shared,
            (Some(chosen), ..) => chosen.contains(&connection.uid),
            (None, ..) => connection.in_chats,
        })
        .collect())
}

/// Tool names must be short and plain, and two services may use the same word.
fn plain(text: &str) -> String {
    text.chars()
        .map(|letter| if letter.is_ascii_alphanumeric() { letter } else { '_' })
        .collect::<String>()
        .trim_matches('_')
        .to_lowercase()
}

fn offered(desk: &Desk, connection: &Connection, action: &Action) -> bool {
    if !action.for_model || action.permission == "never" {
        return false;
    }
    // Several models would ask the person about the same thing one after another.
    let must_ask = action.must_ask(true) || (desk.room && !connection.shared);

    !desk.reads_only || (action.reads_only && !must_ask)
}

/// How many letters the descriptions of the tools take in a request to the model.
pub async fn weight(desk: &Desk) -> laravel::Result<usize> {
    let mut letters = 0;
    for connection in at_hand(desk).await? {
        for action in actions(connection.id).await? {
            if offered(desk, &connection, &action) {
                letters += action.name.len() + action.about.len() + action.input_schema.to_string().len();
            }
        }
    }

    Ok(letters)
}

pub async fn tools(desk: &Desk) -> laravel::Result<(Vec<Tool<ChatAgent>>, HashMap<String, String>)> {
    let (mut tools, mut labels) = (Vec::new(), HashMap::new());
    for connection in at_hand(desk).await? {
        let connection = Arc::new(connection);
        let mut prefix = plain(&connection.name);
        if prefix.len() < 2 {
            prefix = plain(&host_of(&connection.url));
        }
        for action in actions(connection.id).await? {
            if !offered(desk, &connection, &action) || tools.len() >= MOST_TOOLS {
                continue;
            }
            let mut name: String = format!("{prefix}_{}", plain(&action.name)).chars().take(60).collect();
            if labels.contains_key(&name) {
                name = format!("{name}_{}", tools.len());
            }
            let label = format!("service/{}/{}", connection.name.replace('/', " "), action.title);
            let about = format!("[{}] {}", connection.name, action.about);
            let (desk, connection, action) = (desk.clone(), Arc::clone(&connection), Arc::new(action));
            let (schema, shown) = (action.input_schema.clone(), label.clone());
            tools.push(Tool::dynamic(
                name.clone(),
                about,
                schema,
                move |ctx: ToolContext, input| {
                    let (desk, connection, action, label) = (
                        desk.clone(),
                        Arc::clone(&connection),
                        Arc::clone(&action),
                        shown.clone(),
                    );
                    async move {
                        let result = by_model(&desk, &connection, &action, &label, &ctx.tool_call_id, input).await?;

                        Ok(ToolOutput::text(result))
                    }
                },
            ));
            labels.insert(name, label);
        }
    }

    Ok((tools, labels))
}

pub fn question(connection: &Connection, action: &Action, input: &Value, seen_by_all: bool) -> Ask {
    Ask {
        title: action.title.clone(),
        rows: asks::rows_of(input, &action.input_schema),
        to: format!("{}, {}", connection.name, host_of(&connection.url)),
        destroys: action.destroys,
        seen_by_all,
    }
}

async fn by_model(
    desk: &Desk,
    connection: &Connection,
    action: &Action,
    label: &str,
    call_id: &str,
    input: Value,
) -> laravel::Result<String> {
    if desk.rehearsal && !action.reads_only {
        return Ok("This is a trial run, so nothing was sent. In a real run this action would happen now.".to_owned());
    }
    let seen_by_all = desk.room && !connection.shared;
    if seen_by_all || action.must_ask(skills::is_strange(desk.chat_id).await?) {
        let ask = question(connection, action, &input, seen_by_all);
        let decision = asks::ask(desk, call_id, label, ask).await?;
        if let Some(words) = decision.refusal() {
            if decision == Decision::Refused {
                note(
                    connection.id,
                    desk.user.id,
                    Some(desk.chat_id),
                    action,
                    &input,
                    "refused",
                )
                .await?;
            }
            laravel::abort!(422, "{}", words);
        }
    }

    let client = desk.sessions.of(connection).await?;
    let result = call(
        &client,
        connection,
        desk.user.id,
        Some(desk.chat_id),
        action,
        input.clone(),
    )
    .await?;
    if let Some(uri) = &action.screen
        && let Err(error) = keep_screen(desk, connection, action, call_id, &client, uri, &input, &result).await
    {
        tracing::info!(%error, connection = connection.id, "the screen of the service did not open");
    }

    let text = read(desk, &result).await?;
    if result.is_error == Some(true) {
        laravel::abort!(422, "{}", text);
    }

    Ok(text)
}

impl Sessions {
    pub async fn of(&self, connection: &Connection) -> laravel::Result<Arc<Client>> {
        let mut open = self.open.lock().await;
        if let Some(client) = open.get(&connection.id).filter(|client| !client.is_closed()) {
            return Ok(Arc::clone(client));
        }

        let client = Arc::new(enter(connection).await?);
        open.insert(connection.id, Arc::clone(&client));
        if connection.checked_at.is_none_or(|at| at < now_ms() - FRESH_MS) {
            let (id, client) = (connection.id, Arc::clone(&client));
            task::background(async move { learn(id, &client).await })?;
        }

        Ok(client)
    }
}

pub async fn enter(connection: &Connection) -> laravel::Result<Client> {
    let secret = Secret::of(connection.id).await?;
    match connectors::open(connection.id, &connection.url, &secret, connection.auth == "oauth").await {
        Ok(client) => Ok(client),
        Err(trouble) => Err(out_of_reach(connection, &trouble).await?),
    }
}

async fn out_of_reach(connection: &Connection, trouble: &Trouble) -> laravel::Result<laravel::Error> {
    // A refused access stays refused until the person signs in. A failure that passes, such as a limit or a timeout,
    // must not take the service away until somebody presses "Check".
    if matches!(trouble, Trouble::Login(_)) {
        note_trouble(connection, trouble).await?;
    }
    let words = match trouble {
        Trouble::Login(_) => lang::get!(
            "Sign in to :name again: the service no longer accepts the saved access.",
            name = connection.name
        ),
        Trouble::Down(_) => lang::get!(":name does not answer now.", name = connection.name),
    };

    Ok(laravel::abort_with(422, words))
}

pub async fn call(
    client: &Client,
    connection: &Connection,
    user_id: i64,
    chat_id: Option<i64>,
    action: &Action,
    input: Value,
) -> laravel::Result<CallToolResult> {
    let mut params = CallToolRequestParams::new(action.name.clone());
    if let Value::Object(arguments) = input.clone() {
        params = params.with_arguments(arguments);
    }
    let secret = Secret::of(connection.id).await?;
    let answer = timeout(CALL_IN, client.call_tool(params)).await;
    let status = match &answer {
        Ok(Ok(result)) if result.is_error != Some(true) => "done",
        _ => "failed",
    };
    note(connection.id, user_id, chat_id, action, &input, status).await?;

    match answer {
        Ok(Ok(result)) => {
            let mut result = json!(result);
            secret.hide(&mut result);

            Ok(serde_json::from_value(result)?)
        }
        Ok(Err(rmcp::ServiceError::McpError(error))) => laravel::abort!(422, "{}", fault(&error, &secret)),
        Ok(Err(error)) => Err(out_of_reach(connection, &Trouble::of(&error)).await?),
        Err(_) => {
            laravel::abort!(
                422,
                "{}",
                lang::get!(":name does not answer now.", name = connection.name)
            )
        }
    }
}

/// What a service said about an action that failed. Its words may repeat the key, and the numbers and
/// the names of its fields live in `data`, so both are kept and only the key is covered.
fn fault(error: &ErrorData, secret: &Secret) -> String {
    let said = match &error.data {
        Some(data) if !data.is_null() => format!("{} {data}", error.message),
        _ => error.message.to_string(),
    };
    let mut said = json!(said);
    secret.hide(&mut said);

    said.as_str().unwrap_or_default().chars().take(1_000).collect()
}

async fn note(
    connection_id: i64,
    user_id: i64,
    chat_id: Option<i64>,
    action: &Action,
    input: &Value,
    status: &str,
) -> laravel::Result<()> {
    let words: String = asks::rows_of(input, &action.input_schema)
        .iter()
        .map(|row| row.value.replace('\n', " "))
        .find(|value| !value.is_empty())
        .unwrap_or_default()
        .chars()
        .take(80)
        .collect();
    let (title, now) = (&action.title, now_ms());

    db::query!(
        "INSERT INTO connection_calls (connection_id, user_id, chat_id, tool, words, status, created_at)
         VALUES ({connection_id}, {user_id}, {chat_id}, {title}, {words}, {status}, {now})"
    )
    .insert()
    .await?;

    Ok(())
}

/// The result as text for the model. Pictures go to the person.
async fn read(desk: &Desk, result: &CallToolResult) -> laravel::Result<String> {
    let mut text = String::new();
    for part in &result.content {
        match part {
            ContentBlock::Text(part) => text.push_str(&part.text),
            ContentBlock::Image(picture) => {
                if let Ok(bytes) = BASE64_STANDARD.decode(&picture.data) {
                    let from = Origin {
                        chat_id: Some(desk.chat_id),
                        ..Origin::default()
                    };
                    let mime = Some(picture.mime_type.as_str());
                    let file = files::store(&desk.user, &desk.seat, "picture", mime, bytes, from).await?;
                    files::attach(desk.answer_id, file.id).await?;
                    text.push_str("[a picture, already shown to the person]");
                }
            }
            ContentBlock::Resource(found) => {
                if let ResourceContents::TextResourceContents { text: words, .. } = &found.resource {
                    text.push_str(words);
                }
            }
            ContentBlock::ResourceLink(link) => text.push_str(&format!("{}: {}", link.name, link.uri)),
            _ => {}
        }
        text.push('\n');
    }
    if text.trim().is_empty()
        && let Some(found) = &result.structured_content
    {
        text = found.to_string();
    }

    Ok(text.chars().take(RESULT_CHARS).collect())
}

#[expect(clippy::too_many_arguments, reason = "one row of a table")]
async fn keep_screen(
    desk: &Desk,
    connection: &Connection,
    action: &Action,
    call_id: &str,
    client: &Client,
    uri: &str,
    input: &Value,
    result: &CallToolResult,
) -> laravel::Result<()> {
    let found = timeout(CALL_IN, client.read_resource(ReadResourceRequestParams::new(uri)))
        .await?
        .map_err(|_| laravel::abort_with(422, "the service did not give its screen"))?;
    let (html, meta) = found
        .contents
        .into_iter()
        .find_map(|part| match part {
            ResourceContents::TextResourceContents { text, meta, .. } => Some((text, meta)),
            ResourceContents::BlobResourceContents { blob, meta, .. } => {
                let bytes = BASE64_STANDARD.decode(blob).ok()?;

                Some((String::from_utf8(bytes).ok()?, meta))
            }
            _ => None,
        })
        .or_abort(422)?;
    laravel::abort_if(html.len() > SCREEN_BYTES, 413)?;
    let html = html.replace('\0', "");
    let meta = meta
        .map(|meta| Value::Object(meta.0)["ui"].clone())
        .unwrap_or(json!(null))
        .to_string();
    let (answer_id, connection_id) = (desk.answer_id, connection.id);
    let (service, host, tool) = (&connection.name, host_of(&connection.url), &action.name);
    let (input, result) = (input.to_string(), serde_json::to_string(result)?);

    db::query!(
        "INSERT INTO screens (message_id, call_id, connection_id, service, host, tool, html, meta, input, result)
         VALUES ({answer_id}, {call_id}, {connection_id}, {service}, {host}, {tool}, {html}, {meta}, {input}, {result})
         ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}
