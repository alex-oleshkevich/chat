use std::time::Duration;

use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use laravel::http::client;
use laravel::prelude::*;
use laravel::{crypt, db};
use serde::Serialize;
use web_push_native::jwt_simple::algorithms::{ECDSAP256PublicKeyLike, ES256KeyPair};
use web_push_native::{Auth, WebPushBuilder, p256};

use crate::actions::phones;

const CONTACT: &str = "https://chat.aresa.me";
// The address comes from the browser, so only the services of known browsers are written to.
const SERVICES: [&str; 6] = [
    "fcm.googleapis.com",
    "jmt17.google.com",
    ".push.services.mozilla.com",
    ".push.apple.com",
    ".notify.windows.com",
    "android.googleapis.com",
];

#[derive(Serialize)]
pub struct Message {
    pub title: String,
    pub body: String,
    pub link: String,
    /// Shown on the icon of the installed app.
    pub unread: usize,
    /// The step that waits for a decision.
    pub reference: Option<String>,
    /// The whole question is in the body, so a phone may offer yes and no right under it.
    pub answers: bool,
}

#[derive(db::FromRow)]
struct Subscription {
    id: i64,
    endpoint: String,
    p256dh: String,
    auth: String,
}

pub fn is_known(endpoint: &str) -> bool {
    url::Url::parse(endpoint).is_ok_and(|url| {
        url.scheme() == "https"
            && url.port().is_none()
            && url.host_str().is_some_and(|host| {
                SERVICES
                    .iter()
                    .any(|service| host == *service || (service.starts_with('.') && host.ends_with(service)))
            })
    })
}

// The pair is made once and kept: browsers tie their subscriptions to it.
async fn keys() -> laravel::Result<ES256KeyPair> {
    let made = crypt::encrypt_string(&BASE64_URL_SAFE_NO_PAD.encode(ES256KeyPair::generate().to_bytes()))?;
    db::query!("UPDATE platform SET push_key_cipher = {made} WHERE push_key_cipher IS NULL")
        .update()
        .await?;
    let sealed = db::query!("SELECT push_key_cipher FROM platform")
        .scalar::<String>()
        .await?
        .or_abort(500)?;
    let bytes = BASE64_URL_SAFE_NO_PAD.decode(crypt::decrypt_string(&sealed)?)?;

    ES256KeyPair::from_bytes(&bytes).map_err(|error| laravel::abort_with(500, error.to_string()))
}

pub async fn public_key() -> laravel::Result<String> {
    Ok(BASE64_URL_SAFE_NO_PAD.encode(keys().await?.public_key().public_key().to_bytes_uncompressed()))
}

pub fn check(p256dh: &str, auth: &str) -> laravel::Result<()> {
    let known = parse(p256dh, auth);
    laravel::abort_if(known.is_none(), 422)
}

fn parse(p256dh: &str, auth: &str) -> Option<(p256::PublicKey, Auth)> {
    let key = BASE64_URL_SAFE_NO_PAD.decode(p256dh.trim_end_matches('=')).ok()?;
    let auth = BASE64_URL_SAFE_NO_PAD.decode(auth.trim_end_matches('=')).ok()?;

    Some((p256::PublicKey::from_sec1_bytes(&key).ok()?, auth.try_into().ok()?))
}

pub async fn send(user_id: i64, message: &Message) -> laravel::Result<()> {
    let blocked = db::query!("SELECT blocked_at IS NOT NULL FROM users WHERE id = {user_id}")
        .scalar::<bool>()
        .await?;
    if blocked == Some(true) {
        return Ok(());
    }
    let (phones, browsers) = tokio::join!(phones::send(user_id, message), send_to_browsers(user_id, message));

    phones.and(browsers)
}

async fn send_to_browsers(user_id: i64, message: &Message) -> laravel::Result<()> {
    let devices: Vec<Subscription> =
        db::query!("SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = {user_id}")
            .select_as()
            .await?;
    if devices.is_empty() {
        return Ok(());
    }
    let (keys, body) = (keys().await?, serde_json::to_vec(message)?);

    for Subscription {
        id,
        endpoint,
        p256dh,
        auth,
    } in devices
    {
        let Some((key, auth)) = parse(&p256dh, &auth) else {
            continue;
        };
        let request = WebPushBuilder::new(endpoint.parse()?, key, auth)
            .with_vapid(&keys, CONTACT)
            .build(body.clone())
            .map_err(|error| laravel::abort_with(500, error.to_string()))?;
        let mut sending = client::post(&endpoint).total_timeout(Duration::from_secs(15));
        for (name, value) in request.headers() {
            if name != "content-length" && name != "content-type" {
                sending = sending.header(name.as_str(), value.to_str().unwrap_or_default());
            }
        }

        match sending.body(request.into_body(), "application/octet-stream").await {
            Ok(answer) if matches!(answer.status().as_u16(), 404 | 410) => {
                db::query!("DELETE FROM push_subscriptions WHERE id = {id}")
                    .delete()
                    .await?;
            }
            Ok(answer) if !answer.successful() => {
                tracing::warn!(status = answer.status().as_u16(), "a push service refused a message");
            }
            Err(error) => tracing::warn!(%error, "a push service does not respond"),
            Ok(_) => {}
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_browser_services_get_messages() {
        assert!(is_known("https://fcm.googleapis.com/fcm/send/abc"));
        assert!(is_known("https://jmt17.google.com/fcm/send/abc"));
        assert!(is_known("https://updates.push.services.mozilla.com/wpush/v2/abc"));
        for other in [
            "http://fcm.googleapis.com/a",
            "https://fcm.googleapis.com.evil.example/a",
            "https://evilfcm.googleapis.com/a",
            "https://127.0.0.1/a",
            "https://fcm.googleapis.com:8443/a",
        ] {
            assert!(!is_known(other), "{other}");
        }
    }
}
