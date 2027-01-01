use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::actions::{chats, guests};
use crate::http::handlers::artifacts::{Paper, Purpose, Wanted, export, sandboxed};
use crate::http::handlers::files::{View, respond};
use crate::http::handlers::forks::NewFork;
use crate::models::{Seat, User};

pub async fn show(Params(token): Params<String>) -> laravel::Result<Page> {
    let opened = guests::find(&token).await?;
    let messages = opened.shown().await?;

    Ok(inertia::render(
        "Guest",
        props! { token => token, chat => json!({ "title": opened.title, "live": opened.live, "updated_at": opened.updated_at }), messages },
    ))
}

/// A guest passes the sign-in page on the way and comes back to the chat.
pub async fn enter(_: Authenticated<User>, Params(token): Params<String>) -> Redirect {
    Redirect::to(format!("/t/{token}"))
}

pub async fn store(
    user: Authenticated<User>,
    Params(token): Params<String>,
    Valid(form): Valid<NewFork>,
) -> laravel::Result<Json<serde_json::Value>> {
    let seat = Seat::of(&user).await?;
    let opened = guests::find(&token).await?;
    // Those who are in the chat already go on in it.
    let uid = match chats::find(&user, &seat, &opened.uid).await {
        Ok(chat) => chat.uid,
        Err(_) => opened.take(&user, &seat, &form.client_id).await?,
    };

    Ok(Json(json!({ "uid": uid })))
}

pub async fn file(
    Params((token, uid)): Params<(String, String)>,
    Query(view): Query<View>,
) -> laravel::Result<Response> {
    respond(guests::find(&token).await?.file(&uid).await?, &view).await
}

pub async fn artifact(Params((token, uid)): Params<(String, String)>) -> laravel::Result<Json<serde_json::Value>> {
    let found = guests::find(&token).await?.artifact(&uid).await?;

    Ok(Json(
        json!({ "uid": found.uid, "title": found.title, "kind": found.kind, "content": found.content }),
    ))
}

pub async fn raw(
    Params((token, uid)): Params<(String, String)>,
    Query(paper): Query<Paper>,
) -> laravel::Result<Response> {
    let found = guests::find(&token).await?.artifact(&uid).await?;

    sandboxed(found, Purpose::look_or_print(paper.print)).await
}

pub async fn download(
    Params((token, uid)): Params<(String, String)>,
    Query(wanted): Query<Wanted>,
) -> laravel::Result<Response> {
    export(guests::find(&token).await?.artifact(&uid).await?, &wanted.format).await
}
