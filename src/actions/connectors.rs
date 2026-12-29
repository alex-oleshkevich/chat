use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use laravel::http::client::reqwest;
use laravel::prelude::*;
use laravel::{crypt, db, lang};
use rmcp::model::{ClientCapabilities, ClientConfig, Implementation, ProtocolVersion};
use rmcp::service::{ClientInitializeError, RunningService};
use rmcp::transport::auth::{
    AuthClient, AuthError, AuthorizationManager, AuthorizationMetadata, AuthorizationRequest, AuthorizationSession,
    CredentialRefreshGuard, CredentialStore, OAuthClientConfig, StoredCredentials,
};
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransport, StreamableHttpClientTransportConfig};
use rmcp::{RoleClient, ServiceExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

use crate::actions::web;

pub type Client = RunningService<RoleClient, ClientConfig>;

const OPEN_IN: Duration = Duration::from_secs(25);
const LOGIN_IN: Duration = Duration::from_secs(20 * 60);

/// Everything that opens the door to a service. Kept sealed, never leaves the server.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Secret {
    key: Option<String>,
    /// The header for the key when the service does not take it as a bearer token.
    header: Option<String>,
    client_secret: Option<String>,
    credentials: Option<StoredCredentials>,
    metadata: Option<AuthorizationMetadata>,
}

impl Secret {
    pub fn with_key(key: Option<&str>, header: Option<&str>) -> Self {
        Self {
            key: key.map(ToOwned::to_owned),
            header: header.map(ToOwned::to_owned),
            ..Self::default()
        }
    }

    /// The same door with another key.
    pub fn rekeyed(self, key: &str) -> Self {
        Self {
            key: Some(key.to_owned()),
            ..self
        }
    }

    /// A service may repeat what it was sent, and others in the chat read its answers.
    pub fn hide(&self, answer: &mut Value) {
        fn cover(value: &mut Value, words: &[&str]) {
            match value {
                Value::String(text) => {
                    for word in words {
                        if text.contains(word) {
                            *text = text.replace(word, "…");
                        }
                    }
                }
                Value::Array(items) => items.iter_mut().for_each(|item| cover(item, words)),
                Value::Object(fields) => fields.values_mut().for_each(|field| cover(field, words)),
                _ => {}
            }
        }
        let saved = serde_json::json!(self.credentials);
        let token = saved["token_response"]["access_token"].as_str();
        let key = self.key.as_deref();
        let bare = key.and_then(|key| key.split_whitespace().last());
        // A shorter word would cover plain words of the answer too.
        let words: Vec<&str> = [key, bare, token]
            .into_iter()
            .flatten()
            .filter(|word| word.len() >= 8)
            .collect();

        cover(answer, &words);
    }

    pub fn seal(&self) -> laravel::Result<String> {
        crypt::encrypt_string(&serde_json::to_string(self)?)
    }

    pub async fn of(connection_id: i64) -> laravel::Result<Self> {
        let sealed = db::query!("SELECT secret_cipher FROM connections WHERE id = {connection_id}")
            .scalar::<Option<String>>()
            .await?
            .flatten();

        match sealed {
            Some(sealed) => Ok(serde_json::from_str(&crypt::decrypt_string(&sealed)?)?),
            None => Ok(Self::default()),
        }
    }

    pub async fn save(&self, connection_id: i64) -> laravel::Result<()> {
        let sealed = self.seal()?;
        let kept = db::query!(
            "UPDATE connections SET secret_cipher = {sealed} WHERE id = {connection_id} AND deleted_at IS NULL"
        )
        .update()
        .await?;

        laravel::abort_if(kept == 0, 404)
    }
}

pub enum Trouble {
    /// The service wants the person to sign in. Holds its own words about where.
    Login(Option<String>),
    Down(String),
}

impl Trouble {
    pub fn of(error: &(impl std::fmt::Debug + std::fmt::Display)) -> Self {
        // The library wraps the reason in several boxes that differ between the first request and later ones.
        let words = format!("{error:?}");
        if [
            "AuthRequired",
            "AuthorizationRequired",
            "TokenRefreshRejected",
            "HTTP 401",
        ]
        .iter()
        .any(|sign| words.contains(sign))
        {
            Self::Login(None)
        } else {
            Self::Down(reason(&error.to_string()))
        }
    }
}

/// The words of a service may repeat the key it was sent, so only the status is kept.
fn reason(words: &str) -> String {
    words
        .find("HTTP ")
        .and_then(|at| words.get(at..at + 8))
        .filter(|status| status[5..].bytes().all(|byte| byte.is_ascii_digit()))
        .unwrap_or("no answer")
        .to_owned()
}

/// What a failed sign-in may tell the log.
fn blame(error: &AuthError) -> String {
    let words = format!("{error:?}");
    let kind = words.split(['(', ' ']).next().unwrap_or_default();

    format!("{kind}, {}", reason(&error.to_string()))
}

struct PublicOnly;

impl reqwest::dns::Resolve for PublicOnly {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(async move {
            let addresses: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if addresses.is_empty() || !addresses.iter().all(|address| web::is_reachable(address.ip())) {
                return Err("this address is not public".into());
            }

            Ok(Box::new(addresses.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

static HTTP: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .dns_resolver(Arc::new(PublicOnly))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(180))
        .user_agent("ChatConnector/1.0")
        .build()
        .expect("the client has no dynamic settings")
});

/// The resolver above never sees an address that is a bare number, so what the service names is checked here.
pub async fn check_doors(metadata: &AuthorizationMetadata) -> laravel::Result<()> {
    let doors = [&metadata.authorization_endpoint, &metadata.token_endpoint];
    for door in doors.into_iter().chain(&metadata.registration_endpoint) {
        check_address(door).await?;
    }

    Ok(())
}

/// An address a person may connect to. The host is checked again at every request.
pub async fn check_address(address: &str) -> laravel::Result<Url> {
    let refused = || laravel::abort_with(422, lang::get!("This address cannot be opened."));
    let url = Url::parse(address.trim()).map_err(|_| refused())?;
    if url.scheme() != "https" && !cfg!(debug_assertions) {
        laravel::abort!(422, "{}", lang::get!("The address must start with https://."));
    }
    web::resolve(&url).await?;

    Ok(url)
}

fn about_us() -> ClientConfig {
    let mut can = ClientCapabilities::default();
    let screens = serde_json::json!({ "mimeTypes": ["text/html;profile=mcp-app"] });
    can.extensions = Some(
        [(
            "io.modelcontextprotocol/ui".to_owned(),
            screens.as_object().cloned().unwrap_or_default(),
        )]
        .into(),
    );

    // The newest version has no handshake, and Stripe refuses a handshake that names it.
    ClientConfig::new(can, Implementation::new("chat", env!("CARGO_PKG_VERSION")))
        .with_protocol_version(ProtocolVersion::LATEST_WITH_INITIALIZE)
}

pub async fn open(connection_id: i64, url: &str, secret: &Secret, oauth: bool) -> Result<Client, Trouble> {
    let mut config = StreamableHttpClientTransportConfig::with_uri(url);
    let opening = async {
        if oauth {
            let manager = signed_in(connection_id, url).await?;
            let transport = StreamableHttpClientTransport::with_client(AuthClient::new(HTTP.clone(), manager), config);

            return about_us().serve(transport).await.map_err(|error| initial(&error));
        }
        match (&secret.header, &secret.key) {
            (Some(header), Some(key)) => {
                let name = header.parse().map_err(|_| Trouble::Down("bad header".to_owned()))?;
                let value = key.parse().map_err(|_| Trouble::Down("bad key".to_owned()))?;
                config = config.custom_headers(HashMap::from([(name, value)]));
            }
            (None, Some(key)) => config = config.auth_header(key.as_str()),
            _ => {}
        }
        let transport = StreamableHttpClientTransport::with_client(HTTP.clone(), config);

        about_us()
            .serve(transport)
            .await
            .map_err(|error| match initial(&error) {
                Trouble::Down(reason) if reason == "HTTP 403" && secret.key.is_some() => Trouble::Login(None),
                trouble => trouble,
            })
    };

    tokio::time::timeout(OPEN_IN, opening)
        .await
        .unwrap_or_else(|_| Err(Trouble::Down("no answer".to_owned())))
}

fn initial(error: &ClientInitializeError) -> Trouble {
    match error.auth_challenge() {
        Some(challenge) => Trouble::Login(Some(challenge.to_owned())),
        None => Trouble::of(error),
    }
}

/// The saved tokens of one connection.
struct Vault {
    connection_id: i64,
}

fn broken(error: laravel::Error) -> AuthError {
    AuthError::CredentialStoreError(error.to_string())
}

#[async_trait]
impl CredentialStore for Vault {
    async fn load(&self) -> Result<Option<StoredCredentials>, AuthError> {
        Ok(Secret::of(self.connection_id).await.map_err(broken)?.credentials)
    }

    async fn save(&self, credentials: StoredCredentials) -> Result<(), AuthError> {
        let mut secret = Secret::of(self.connection_id).await.map_err(broken)?;
        secret.credentials = Some(credentials);

        secret.save(self.connection_id).await.map_err(broken)
    }

    async fn clear(&self) -> Result<(), AuthError> {
        let mut secret = Secret::of(self.connection_id).await.map_err(broken)?;
        secret.credentials = None;

        secret.save(self.connection_id).await.map_err(broken)
    }

    // A refresh token works once, so two answers must not spend it at the same time.
    async fn acquire_refresh_guard(&self) -> Result<Option<CredentialRefreshGuard>, AuthError> {
        static DOORS: LazyLock<Mutex<HashMap<i64, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(Mutex::default);
        let door = Arc::clone(DOORS.lock().unwrap().entry(self.connection_id).or_default());

        Ok(Some(CredentialRefreshGuard::new(door.lock_owned().await)))
    }
}

async fn manager(connection_id: i64, url: &str) -> Result<AuthorizationManager, AuthError> {
    let mut manager = if cfg!(debug_assertions) {
        AuthorizationManager::new_allowing_private_addresses(url).await?
    } else {
        AuthorizationManager::new(url).await?
    };
    manager.with_client(HTTP.clone())?;
    manager.set_credential_store(Vault { connection_id });

    Ok(manager)
}

async fn signed_in(connection_id: i64, url: &str) -> Result<AuthorizationManager, Trouble> {
    let secret = Secret::of(connection_id)
        .await
        .map_err(|_| Trouble::Down("the saved access did not open".to_owned()))?;
    // Without the checked metadata the library would look it up again by itself.
    let metadata = secret.metadata.clone().ok_or(Trouble::Login(None))?;
    let mut manager = manager(connection_id, url).await.map_err(|error| Trouble::of(&error))?;
    manager.set_metadata(metadata);
    if !manager
        .initialize_from_store()
        .await
        .map_err(|error| Trouble::of(&error))?
    {
        return Err(Trouble::Login(None));
    }
    if let (Some(word), Some(saved)) = (secret.client_secret, secret.credentials) {
        manager
            .configure_client(OAuthClientConfig::new(saved.client_id, return_address()).with_client_secret(word))
            .map_err(|error| Trouble::of(&error))?;
    }

    Ok(manager)
}

fn site() -> String {
    laravel::config().app.url.trim_end_matches('/').to_owned()
}

pub fn return_address() -> String {
    format!("{}/connect/done", site())
}

/// The page that tells sign-in servers who we are, so no registration is needed.
pub fn identity() -> Value {
    serde_json::json!({
        "client_id": format!("{}/connect/client.json", site()),
        "client_name": laravel::config().app.name,
        "client_uri": site(),
        "redirect_uris": [return_address()],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
        "application_type": "web",
    })
}

struct Login {
    session: AuthorizationSession,
    metadata: AuthorizationMetadata,
    connection_id: i64,
    user_id: i64,
    since: Instant,
}

// shortcut: kept in memory, so a restart asks people in the middle of a sign-in to press the button again; move to the
// database when there is more than one server process.
static LOGINS: LazyLock<Mutex<HashMap<String, Login>>> = LazyLock::new(Mutex::default);

/// Gives the address where the person signs in to the service.
pub async fn start_login(
    connection_id: i64,
    user_id: i64,
    url: &str,
    challenge: Option<String>,
) -> laravel::Result<String> {
    let begin = async {
        let mut manager = manager(connection_id, url).await?;
        let metadata = manager
            .resolve_metadata_from_challenge(challenge.as_deref())
            .await?
            .metadata;
        check_doors(&metadata).await.map_err(broken)?;
        manager.set_metadata(metadata.clone());

        let mut request = AuthorizationRequest::new(return_address())
            .with_client_name(laravel::config().app.name.clone())
            .with_application_type("web")
            .with_initial_scope_selection();
        let host = Url::parse(url)
            .ok()
            .and_then(|url| url.host_str().map(ToOwned::to_owned));
        let mut client_secret = None;
        if let Some((client_id, secret)) = known_client(host.unwrap_or_default()).await.map_err(broken)? {
            request = request.with_preregistered_client(client_id);
            client_secret = secret;
        } else if site().starts_with("https://") && takes_identity(&metadata) {
            request = request.with_client_metadata_url(format!("{}/connect/client.json", site()));
        } else {
            let scopes = manager.select_initial_scopes(&[]).await;
            let scopes: Vec<&str> = scopes.iter().map(String::as_str).collect();
            let client = manager
                .register_client(&laravel::config().app.name, &return_address(), &scopes)
                .await?;
            request = request.with_preregistered_client(client.client_id);
            client_secret = client.client_secret;
        }
        if let Some(secret) = &client_secret {
            request = request.with_client_secret(secret);
        }

        let session = AuthorizationSession::new(manager, request)
            .await
            .map_err(|(_, error)| error)?;

        Ok::<_, AuthError>((session, client_secret, metadata))
    };
    let (session, client_secret, metadata) = begin.await.map_err(|error| {
        tracing::warn!(error = blame(&error), connection_id, "sign-in could not start");

        laravel::abort_with(
            422,
            lang::get!("This service does not let new apps sign in by themselves. Ask it for a key and add it here."),
        )
    })?;

    let mut secret = Secret::of(connection_id).await?;
    secret.client_secret = client_secret;
    secret.credentials = None;
    secret.metadata = None;
    secret.save(connection_id).await?;

    let address = session.get_authorization_url().to_owned();
    let state = Url::parse(&address)?
        .query_pairs()
        .find(|(key, _)| key == "state")
        .map(|(_, value)| value.into_owned())
        .or_abort(500)?;
    let mut logins = LOGINS.lock().unwrap();
    logins.retain(|_, login| login.since.elapsed() < LOGIN_IN);
    logins.insert(
        state,
        Login {
            session,
            metadata,
            connection_id,
            user_id,
            since: Instant::now(),
        },
    );

    Ok(address)
}

fn takes_identity(metadata: &AuthorizationMetadata) -> bool {
    metadata
        .additional_fields
        .get("client_id_metadata_document_supported")
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

pub async fn known_hosts() -> laravel::Result<Vec<String>> {
    db::query!("SELECT host FROM connector_clients")
        .select()
        .await?
        .iter()
        .map(|row| row.try_get("host"))
        .collect()
}

/// Services that know us only by an id the operator got from them.
async fn known_client(host: String) -> laravel::Result<Option<(String, Option<String>)>> {
    let Some(row) = db::query!("SELECT client_id, secret_cipher FROM connector_clients WHERE host = {host}")
        .select_one()
        .await?
    else {
        return Ok(None);
    };
    let sealed: Option<String> = row.try_get("secret_cipher")?;

    Ok(Some((
        row.try_get("client_id")?,
        sealed.as_deref().map(crypt::decrypt_string).transpose()?,
    )))
}

/// The person came back from the service. Returns the connection that is signed in now.
pub async fn finish_login(user_id: i64, state: &str, query: &str) -> laravel::Result<i64> {
    let expired = || laravel::abort_with(422, lang::get!("This sign-in is too old. Start it again."));
    let login = {
        let mut logins = LOGINS.lock().unwrap();
        // Someone else's link must not sign this person's connection in to a stranger's account.
        if logins.get(state).is_none_or(|login| login.user_id != user_id) {
            return Err(expired());
        }
        logins.remove(state).ok_or_else(expired)?
    };
    if login.since.elapsed() > LOGIN_IN {
        return Err(expired());
    }
    login
        .session
        .handle_callback_url(&format!("{}?{query}", return_address()))
        .await
        .map_err(|error| {
            tracing::warn!(
                error = blame(&error),
                connection_id = login.connection_id,
                "sign-in did not finish"
            );

            laravel::abort_with(422, lang::get!("The service did not let you in. Try again."))
        })?;

    let mut secret = Secret::of(login.connection_id).await?;
    secret.metadata = Some(login.metadata);
    secret.save(login.connection_id).await?;

    Ok(login.connection_id)
}
