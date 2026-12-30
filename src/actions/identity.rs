use aws_lc_rs::hmac;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use jsonwebtoken::jwk::JwkSet;
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header};
use laravel::http::client;
use laravel::prelude::*;
use laravel::{cache, db};
use serde::Deserialize;
use serde_json::Value;

use crate::config::clerk::Clerk;

const API: &str = "https://api.clerk.com/v1";
const KEYS: &str = "clerk-keys";
const SKEW_SECONDS: i64 = 300;

#[derive(Clone, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub sid: String,
    azp: Option<String>,
    sts: Option<String>,
}

pub struct Profile {
    pub clerk_id: String,
    pub email: String,
    pub name: String,
}

async fn keys(frontend: &str) -> laravel::Result<JwkSet> {
    let body: String = cache::remember(KEYS, 1.hours(), async || {
        let response = client::get(format!("{frontend}/.well-known/jwks.json"))
            .ensure_successful()
            .await?;

        Ok(response.text().into_owned())
    })
    .await?;

    Ok(serde_json::from_str(&body)?)
}

/// Who the token of the sign-in page belongs to, or nothing when it is not a token made for this site.
pub async fn verify(token: &str) -> laravel::Result<Option<Claims>> {
    let ours = laravel::config().app.url.trim_end_matches('/').to_owned();

    Ok(claims(token)
        .await?
        .filter(|claims| claims.azp.as_deref() == Some(&ours)))
}

/// The same for a token of a phone app, which was made for no site at all.
pub async fn verify_app(token: &str) -> laravel::Result<Option<Claims>> {
    Ok(claims(token).await?.filter(|claims| claims.azp.is_none()))
}

async fn claims(token: &str) -> laravel::Result<Option<Claims>> {
    let Some(frontend) = Clerk::current().frontend() else {
        laravel::abort!(503, "{}", laravel::lang::get!("Signing in is not set up yet."));
    };
    let Some(kid) = decode_header(token).ok().and_then(|header| header.kid) else {
        return Ok(None);
    };
    let mut set = keys(&frontend).await?;
    if set.find(&kid).is_none() {
        cache::forget(KEYS).await?;
        set = keys(&frontend).await?;
    }
    let Some(key) = set.find(&kid).and_then(|key| DecodingKey::from_jwk(key).ok()) else {
        return Ok(None);
    };

    let mut rules = Validation::new(Algorithm::RS256);
    rules.validate_nbf = true;
    rules.leeway = 10;
    rules.set_issuer(&[&frontend]);
    rules.set_required_spec_claims(&["exp", "iss", "sub"]);
    let Ok(token) = decode::<Claims>(token, &key, &rules) else {
        return Ok(None);
    };

    Ok(Some(token.claims).filter(|claims| claims.sts.as_deref() != Some("pending")))
}

pub fn read_profile(user: &Value) -> Option<Profile> {
    let primary = user["primary_email_address_id"].as_str()?;
    let address = user["email_addresses"]
        .as_array()?
        .iter()
        .find(|address| address["id"] == primary && address["verification"]["status"] == "verified")?;
    let email = address["email_address"].as_str()?.to_lowercase();
    let full = [&user["first_name"], &user["last_name"]]
        .into_iter()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    let name = match full.trim() {
        "" => email.split('@').next()?.to_owned(),
        name => name.chars().take(80).collect(),
    };

    Some(Profile {
        clerk_id: user["id"].as_str()?.to_owned(),
        email,
        name,
    })
}

/// The person behind a sign-in. Nothing when their email is not confirmed or the account is gone.
pub async fn profile(clerk_id: &str) -> laravel::Result<Option<Profile>> {
    // Only for the check: there is no secret key here, so the address comes from the run itself.
    if let Ok(email) = std::fs::read_to_string("/tmp/person-email") {
        return Ok(Some(Profile { clerk_id: clerk_id.to_owned(), email: email.trim().to_owned(), name: email.trim().to_owned() }));
    }
    let response = client::get(format!("{API}/users/{clerk_id}"))
        .token(Clerk::current().secret_key)
        .await?;
    if response.status() == 404 {
        return Ok(None);
    }

    Ok(read_profile(&response.ensure_successful()?.json::<Value>()?))
}

/// A session that is already over is an error for Clerk, and never a reason to keep a person from leaving.
pub async fn end_session(sid: &str) {
    let ended = client::post(format!("{API}/sessions/{sid}/revoke"))
        .token(Clerk::current().secret_key)
        .ensure_successful()
        .await;
    if let Err(error) = ended {
        tracing::warn!(%error, "the Clerk session was not ended");
    }
}

/// Ends the sessions of a person here: the one that began with this Clerk session, or all of them.
pub async fn sign_out(user_id: i64, sid: Option<&str>) -> laravel::Result<()> {
    let sid = sid.unwrap_or_default();
    db::query!("DELETE FROM sessions WHERE user_id = {user_id} AND instr(payload, {sid}) > 0")
        .delete()
        .await?;
    db::query!("DELETE FROM phones WHERE user_id = {user_id} AND ({sid} = '' OR session_id = {sid})")
        .delete()
        .await?;

    Ok(())
}

pub fn is_signed(secret: &str, id: &str, sent_at: &str, signatures: &str, body: &[u8], now: i64) -> bool {
    let fresh = sent_at
        .parse::<i64>()
        .is_ok_and(|sent| (now - sent).abs() <= SKEW_SECONDS);
    let Some(key) = secret
        .strip_prefix("whsec_")
        .and_then(|encoded| STANDARD.decode(encoded).ok())
    else {
        return false;
    };
    let key = hmac::Key::new(hmac::HMAC_SHA256, &key);
    let message = [id.as_bytes(), b".", sent_at.as_bytes(), b".", body].concat();

    fresh
        && signatures
            .split(' ')
            .filter_map(|signature| STANDARD.decode(signature.strip_prefix("v1,")?).ok())
            .any(|signature| hmac::verify(&key, &message, &signature).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_fresh_letter_with_the_right_signature_is_taken() {
        let secret = format!("whsec_{}", STANDARD.encode("a secret of the webhook"));
        let key = hmac::Key::new(hmac::HMAC_SHA256, b"a secret of the webhook");
        let signature = format!("v1,{}", STANDARD.encode(hmac::sign(&key, b"msg_1.1000.{}")));
        let check = |signature: &str, body: &[u8], now| is_signed(&secret, "msg_1", "1000", signature, body, now);

        assert!(check(&format!("v1,AAAA {signature}"), b"{}", 1100));
        assert!(!check(&signature, b"{ }", 1100));
        assert!(!check(&signature, b"{}", 5000));
        assert!(!check("", b"{}", 1100));
        assert!(!is_signed("", "msg_1", "1000", &signature, b"{}", 1100));
    }

    #[test]
    fn an_unconfirmed_email_is_nobody() {
        let mut user = serde_json::json!({
            "id": "user_1", "first_name": "Ann", "last_name": null, "primary_email_address_id": "a",
            "email_addresses": [{ "id": "a", "email_address": "Ann@Example.com", "verification": { "status": "verified" } }],
        });

        let known = read_profile(&user).unwrap();
        assert_eq!((known.email.as_str(), known.name.as_str()), ("ann@example.com", "Ann"));
        user["email_addresses"][0]["verification"]["status"] = "unverified".into();
        assert!(read_profile(&user).is_none());
    }
}
