use std::time::Duration;

use laravel::db;
use laravel::http::client;
use serde::Deserialize;
use serde_json::json;

use crate::actions::push::Message;
use crate::support::clock::now_ms;

/// Passes notices on to Apple and Google.
const SERVICE: &str = "https://exp.host/--/api/v2/push/send";

#[derive(Deserialize)]
struct Receipts {
    data: Vec<Receipt>,
}

#[derive(Deserialize)]
struct Receipt {
    details: Option<Details>,
}

#[derive(Deserialize)]
struct Details {
    error: Option<String>,
}

pub fn is_token(token: &str) -> bool {
    token
        .strip_prefix("ExponentPushToken[")
        .or_else(|| token.strip_prefix("ExpoPushToken["))
        .and_then(|rest| rest.strip_suffix(']'))
        .is_some_and(|id| {
            !id.is_empty()
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"-_".contains(&byte))
        })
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
    let letters: Vec<_> = tokens
        .iter()
        .map(|token| {
            let mut letter = json!({
                "to": token, "title": message.title, "body": message.body, "channelId": "default", "priority": "high",
                "badge": message.unread, "data": { "link": message.link, "reference": message.reference },
            });
            if message.answers {
                letter["categoryId"] = json!("ask");
            }

            letter
        })
        .collect();

    let answer = client::post(SERVICE)
        .total_timeout(Duration::from_secs(15))
        .json(&letters)
        .await;
    let answer = match answer {
        Ok(answer) if answer.successful() => answer,
        Ok(answer) => {
            tracing::warn!(
                status = answer.status().as_u16(),
                "the service for phones refused a message"
            );
            return Ok(());
        }
        Err(error) => {
            tracing::warn!(%error, "the service for phones does not respond");
            return Ok(());
        }
    };

    let receipts = match answer.json::<Receipts>() {
        Ok(receipts) => receipts.data,
        Err(error) => {
            tracing::warn!(%error, "the service for phones answered in another form");
            return Ok(());
        }
    };

    for (token, receipt) in tokens.iter().zip(receipts) {
        match receipt.details.and_then(|details| details.error).as_deref() {
            Some("DeviceNotRegistered") => remove(user_id, token).await?,
            Some(error) => tracing::warn!(error, "a phone did not get a message"),
            None => {}
        }
    }

    Ok(())
}
