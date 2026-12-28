use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use crate::actions::artifacts;
use crate::http::handlers::artifacts::{Paper, Purpose, Wanted, export, sandboxed};

pub async fn show(Params(token): Params<String>) -> laravel::Result<Page> {
    let found = artifacts::by_token(&token).await?;

    Ok(inertia::render(
        "Shared",
        props! {
            token => token,
            artifact => json!({ "title": found.title, "kind": found.kind, "content": found.content, "updated_at": found.updated_at }),
        },
    ))
}

pub async fn raw(Params(token): Params<String>, Query(paper): Query<Paper>) -> laravel::Result<Response> {
    sandboxed(artifacts::by_token(&token).await?, Purpose::look_or_print(paper.print)).await
}

pub async fn download(Params(token): Params<String>, Query(wanted): Query<Wanted>) -> laravel::Result<Response> {
    export(artifacts::by_token(&token).await?, &wanted.format).await
}
