use laravel::container::Inject;
use laravel::db;
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::actions::chats;
use crate::actions::connections::{self, Action, Connection};
use crate::actions::skills;
use crate::models::{Seat, User};
use crate::support::live::Live;

#[laravel::input]
#[validate(authenticated)]
pub struct Verdict {
    allowed: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ScreenCall {
    #[validate(required, max_length(200))]
    tool: String,
    #[serde(default)]
    arguments: Value,
    /// The person has just read what will be sent and said yes.
    #[serde(default)]
    allowed: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Measured {
    #[validate(between(40, 2000))]
    height: i64,
}

#[derive(db::FromRow)]
struct Screen {
    connection_id: Option<i64>,
    tool: String,
    html: String,
    #[db(json)]
    meta: Value,
    #[db(json)]
    input: Value,
    #[db(json)]
    result: Value,
}

/// The person's yes or no to an action the answer waits for.
pub async fn decide(
    user: Authenticated<User>,
    Params((uid, id, call_id)): Params<(String, i64, String)>,
    live: Inject<Live>,
    Valid(verdict): Valid<Verdict>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat_id = chats::find(&user, &seat, &uid).await?.id;
    chats::message(chat_id, id).await?;
    if !live.decide(id, &call_id, user.id, verdict.allowed) {
        laravel::abort!(409, "{}", laravel::lang::get!("This question is no longer open."));
    }

    Ok(StatusCode::NO_CONTENT)
}

// The screen of a service may hold someone's private data, so it opens only for people who can use the connection.
async fn find(user: &User, uid: &str, id: i64, call_id: &str) -> laravel::Result<(i64, Screen, Connection)> {
    let seat = Seat::of(user).await?;
    let chat_id = chats::find(user, &seat, uid).await?.id;
    chats::message(chat_id, id).await?;
    let screen: Screen = db::query!(
        "SELECT connection_id, tool, html, meta, input, result FROM screens WHERE message_id = {id} AND call_id = {call_id}"
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    let connection = connections::all(user, &seat)
        .await?
        .into_iter()
        .find(|connection| Some(connection.id) == screen.connection_id)
        .or_abort(404)?;

    Ok((chat_id, screen, connection))
}

pub async fn show(
    user: Authenticated<User>,
    Params((uid, id, call_id)): Params<(String, i64, String)>,
) -> laravel::Result<Json<Value>> {
    let (chat_id, screen, connection) = find(&user, &uid, id, &call_id).await?;
    let strange = skills::is_strange(chat_id).await?;
    let actions: Vec<Action> = connections::actions(connection.id).await?;

    Ok(Json(json!({
        "tool": screen.tool, "input": screen.input, "result": screen.result, "meta": screen.meta, "connection": connection,
        "host": connections::host_of(&connection.url), "domains": domains(&screen.meta, "connectDomains"),
        "actions": actions.iter().map(|action| json!({
            "name": action.name, "title": action.title,
            "when": if action.permission == "never" { "never" } else if action.must_ask(strange) { "ask" } else { "auto" },
        })).collect::<Vec<_>>(),
    })))
}

/// Only plain https addresses pass, so a service cannot slip its own rules into the policy.
fn domains(meta: &Value, key: &str) -> Vec<String> {
    meta["csp"][key]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|domain| {
            let rest = domain.strip_prefix("https://").or(domain.strip_prefix("wss://"));
            rest.is_some_and(|rest| {
                !rest.is_empty()
                    && rest
                        .chars()
                        .all(|letter| letter.is_ascii_alphanumeric() || matches!(letter, '.' | '-' | ':' | '*' | '/'))
            })
        })
        .map(ToOwned::to_owned)
        .collect()
}

fn policy(meta: &Value) -> String {
    let list = |key: &str| domains(meta, key).join(" ");
    let (resources, connect, frames) = (list("resourceDomains"), list("connectDomains"), list("frameDomains"));

    format!(
        "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: {resources}; \
         style-src 'unsafe-inline' {resources}; img-src data: blob: {resources}; font-src data: {resources}; \
         media-src data: blob: {resources}; worker-src blob:; connect-src {connect}; frame-src {frames}; form-action 'none'; \
         base-uri 'none'; frame-ancestors 'self'",
        connect = if connect.is_empty() { "'none'" } else { &connect },
        frames = if frames.is_empty() { "'none'" } else { &frames },
    )
}

pub async fn raw(
    user: Authenticated<User>,
    Params((uid, id, call_id)): Params<(String, i64, String)>,
) -> laravel::Result<Response> {
    let (_, screen, _) = find(&user, &uid, id, &call_id).await?;

    Ok(screen.html.into_response().with_headers([
        ("content-type", "text/html; charset=utf-8"),
        ("content-security-policy", policy(&screen.meta).as_str()),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cache-control", "private, no-store"),
    ]))
}

/// A button on the screen of a service. Whatever has consequences comes back as a question first.
pub async fn call(
    user: Authenticated<User>,
    Params((uid, id, call_id)): Params<(String, i64, String)>,
    Valid(form): Valid<ScreenCall>,
) -> laravel::Result<Json<Value>> {
    let (chat_id, _, connection) = find(&user, &uid, id, &call_id).await?;
    let action = connections::actions(connection.id)
        .await?
        .into_iter()
        .find(|action| action.name == form.tool && action.permission != "never")
        .or_abort(404)?;
    if action.must_ask(skills::is_strange(chat_id).await?) && !form.allowed {
        return Ok(Json(
            json!({ "ask": connections::question(&connection, &action, &form.arguments, false) }),
        ));
    }

    let client = connections::enter(&connection).await?;
    let result = connections::call(&client, &connection, user.id, Some(chat_id), &action, form.arguments).await?;

    Ok(Json(json!({ "result": result })))
}

/// Remembers the height, so an old chat does not jump when it opens.
pub async fn measure(
    user: Authenticated<User>,
    Params((uid, id, call_id)): Params<(String, i64, String)>,
    Valid(form): Valid<Measured>,
) -> laravel::Result<StatusCode> {
    find(&user, &uid, id, &call_id).await?;
    db::query!("UPDATE screens SET height = {form.height} WHERE message_id = {id} AND call_id = {call_id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_service_cannot_widen_its_own_policy() {
        let meta = json!({ "csp": { "connectDomains": ["https://api.example.com", "https://a.com; script-src *", "http://b.com", "*"] } });
        let policy = policy(&meta);

        assert!(
            policy.contains("connect-src https://api.example.com; frame-src 'none'"),
            "{policy}"
        );
        assert!(!policy.contains("allow-same-origin"));
    }
}
