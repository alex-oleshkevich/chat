use std::time::Duration;

use laravel::http::client;
use laravel::prelude::*;
use laravel::{cache, db};
use serde::Deserialize;
use serde_json::{Value, json};
use web_push_native::jwt_simple::algorithms::{RS256KeyPair, RSAKeyPairLike};
use web_push_native::jwt_simple::claims::Claims;

use crate::actions::push::Message;
use crate::config::firebase::{Firebase, ServiceAccount};
use crate::support::clock::now_ms;

const SIGN_IN: &str = "https://oauth2.googleapis.com/token";
const SCOPE: &str = "https://www.googleapis.com/auth/firebase.messaging";
const ACCESS: &str = "firebase:access";

#[derive(Deserialize)]
struct Access {
    access_token: String,
}

pub fn is_token(token: &str) -> bool {
    token.len() > 20
        && token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_:".contains(&byte))
}

/// A phone belongs to the person who signed in on it last, and only until that sign-in ends.
pub async fn add(user_id: i64, token: &str, session_id: &str) -> laravel::Result<()> {
    let now = now_ms();

    db::query!(
        "INSERT INTO phones (user_id, token, session_id, created_at) VALUES ({user_id}, {token}, {session_id}, {now})
         ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, session_id = excluded.session_id"
    )
    .insert()
    .await?;

    Ok(())
}

pub async fn remove(user_id: i64, token: &str) -> laravel::Result<()> {
    db::query!("DELETE FROM phones WHERE user_id = {user_id} AND token = {token}")
        .delete()
        .await?;

    Ok(())
}

pub async fn send(user_id: i64, message: &Message) -> laravel::Result<()> {
    let tokens: Vec<String> =
        db::query!("SELECT token FROM phones WHERE user_id = {user_id} ORDER BY id DESC LIMIT 100")
            .select_as()
            .await?;
    if tokens.is_empty() {
        return Ok(());
    }
    let Some(account) = Firebase::account()? else {
        return Ok(());
    };
    let access = match access(&account).await {
        Ok(access) => access,
        Err(error) => {
            tracing::warn!(%error, "Firebase did not let the server in");
            return Ok(());
        }
    };

    let service = format!(
        "https://fcm.googleapis.com/v1/projects/{}/messages:send",
        account.project_id
    );
    for token in tokens {
        let answer = client::post(&service)
            .token(&access)
            .total_timeout(Duration::from_secs(15))
            .json(letter(&token, message))
            .await;

        match answer {
            Ok(answer) if answer.successful() => {}
            Ok(answer) if is_gone(&answer.json().unwrap_or_default()) => {
                remove(user_id, &token).await?;
                tracing::warn!(user_id, "Firebase does not know a phone, so its address was removed");
            }
            Ok(answer) => {
                let status = answer.status().as_u16();
                if status == 401 {
                    cache::forget(ACCESS).await?;
                }
                tracing::warn!(status, "Firebase refused a message");
            }
            Err(error) => tracing::warn!(%error, "Firebase does not respond"),
        }
    }

    Ok(())
}

/// Only data, because the app draws the notice itself: it knows which chat is open and what may be answered.
fn letter(token: &str, message: &Message) -> Value {
    let mut data = json!({
        "title": message.title, "body": message.body, "link": message.link, "unread": message.unread.to_string(),
        "answers": message.answers.to_string(),
    });
    if let Some(reference) = &message.reference {
        data["reference"] = json!(reference);
    }

    json!({ "message": { "token": token, "data": data, "android": { "priority": "HIGH" } } })
}

/// The app was removed from the phone, or the phone gave it another token, or no phone ever had this one.
fn is_gone(answer: &Value) -> bool {
    let listed = |list: &Value, key: &str, value: &str| {
        list.as_array()
            .is_some_and(|items| items.iter().any(|item| item[key] == value))
    };
    let details = &answer["error"]["details"];

    listed(details, "errorCode", "UNREGISTERED")
        || details.as_array().is_some_and(|items| {
            items
                .iter()
                .any(|item| listed(&item["fieldViolations"], "field", "message.token"))
        })
}

/// Google gives it for an hour.
async fn access(account: &ServiceAccount) -> laravel::Result<String> {
    cache::remember(ACCESS, 50.minutes(), async || {
        let refused = |error: web_push_native::jwt_simple::Error| laravel::abort_with(500, error.to_string());
        let claims = Claims::with_custom_claims(json!({ "scope": SCOPE }), Duration::from_hours(1).into())
            .with_issuer(&account.client_email)
            .with_audience(SIGN_IN);
        let assertion = RS256KeyPair::from_pem(&account.private_key)
            .and_then(|key| key.sign(claims))
            .map_err(refused)?;
        let answer = client::post(SIGN_IN)
            .total_timeout(Duration::from_secs(15))
            .form([
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", assertion.as_str()),
            ])
            .ensure_successful()
            .await?;

        Ok(answer.json::<Access>()?.access_token)
    })
    .await
}
