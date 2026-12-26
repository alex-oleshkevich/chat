use laravel::prelude::*;
use serde_json::Value;

use crate::actions::{accounts, identity, letters, paddle};
use crate::config::clerk::Clerk;
use crate::config::mailbox::Mailbox;
use crate::config::paddle::Paddle;
use crate::models::User;
use crate::support::clock::now_ms;

/// Clerk and Resend sign their calls in the same way.
fn signed_body<'a>(request: &'a Request, secret: &str) -> laravel::Result<&'a [u8]> {
    let header = |name: &str| request.header(name).unwrap_or_default();
    let body = request.content().or_abort(400)?;
    let signed = identity::is_signed(
        secret,
        header("svix-id"),
        header("svix-timestamp"),
        header("svix-signature"),
        body,
        now_ms() / 1000,
    );
    laravel::abort_unless(signed, 401)?;

    Ok(body)
}

pub async fn mail(request: Request) -> laravel::Result<StatusCode> {
    let mailbox = Mailbox::current();
    laravel::abort_unless(mailbox.is_open(), 404)?;
    let event: Value = serde_json::from_slice(signed_body(&request, &mailbox.webhook_secret)?)?;
    if event["type"] == "email.received" {
        letters::take(event["data"]["email_id"].as_str().unwrap_or_default()).await?;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn clerk(request: Request) -> laravel::Result<StatusCode> {
    let event: Value = serde_json::from_slice(signed_body(&request, &Clerk::current().webhook_secret)?)?;
    let data = &event["data"];
    let person = |field: &str| data[field].as_str().unwrap_or_default().to_owned();
    let found = async |clerk_id: String| User::first_where(User::clerk_id.eq(&clerk_id)).await;

    match event["type"].as_str().unwrap_or_default() {
        "session.revoked" | "session.removed" => {
            if let Some(user) = found(person("user_id")).await? {
                identity::sign_out(user.id, data["id"].as_str()).await?;
            }
        }
        "user.deleted" => {
            if let Some(user) = found(person("id")).await? {
                let user_id = user.id;
                accounts::close(user).await?;
                identity::sign_out(user_id, None).await?;
            }
        }
        "user.updated" => {
            if let (Some(mut user), Some(profile)) = (found(person("id")).await?, identity::read_profile(data)) {
                accounts::keep(&mut user, &profile).await?;
            }
        }
        _ => {}
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn paddle(request: Request) -> laravel::Result<StatusCode> {
    let body = request.content().or_abort(400)?;
    let signature = request.header("paddle-signature").unwrap_or_default();
    let signed = paddle::is_signed(&Paddle::current().webhook_secret, signature, body, now_ms() / 1000);
    laravel::abort_unless(signed, 401)?;

    paddle::take(&serde_json::from_slice(body)?).await?;

    Ok(StatusCode::NO_CONTENT)
}
