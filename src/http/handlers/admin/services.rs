use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{crypt, db};
use serde::Serialize;

use crate::actions::connectors;

/// A service that lets people sign in only through an app registered with it by hand.
#[derive(Serialize, db::FromRow)]
struct Client {
    host: String,
    client_id: String,
    has_secret: bool,
}

#[laravel::input]
#[validate(anyone)]
pub struct ClientForm {
    #[transform(lowercase)]
    #[validate(required, max_length(200), regex(r"^[a-z0-9.-]+$"))]
    host: String,
    #[validate(required, max_length(300))]
    client_id: String,
    #[validate(max_length(500))]
    secret: Option<String>,
}

pub async fn index() -> laravel::Result<Page> {
    let clients: Vec<Client> = db::query!(
        "SELECT host, client_id, secret_cipher IS NOT NULL AS has_secret FROM connector_clients ORDER BY host"
    )
    .select_as()
    .await?;

    Ok(inertia::render(
        "Admin/Services",
        props! { clients, return_url => connectors::return_address() },
    ))
}

pub async fn store(Valid(form): Valid<ClientForm>) -> laravel::Result<Redirect> {
    let sealed = form
        .secret
        .as_deref()
        .filter(|secret| !secret.is_empty())
        .map(crypt::encrypt_string)
        .transpose()?;

    db::query!(
        "INSERT INTO connector_clients (host, client_id, secret_cipher) VALUES ({form.host}, {form.client_id}, {sealed})
         ON CONFLICT (host) DO UPDATE SET client_id = excluded.client_id, secret_cipher = excluded.secret_cipher"
    )
    .insert()
    .await?;

    Ok(Redirect::back())
}

pub async fn destroy(Params(host): Params<String>) -> laravel::Result<Redirect> {
    db::query!("DELETE FROM connector_clients WHERE host = {host}")
        .delete()
        .await?;

    Ok(Redirect::back())
}
