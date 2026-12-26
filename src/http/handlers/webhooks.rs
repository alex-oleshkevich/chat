use laravel::prelude::*;
use serde_json::Value;

use crate::actions::{accounts, identity, paddle};
use crate::config::clerk::Clerk;
use crate::config::paddle::Paddle;
use crate::models::User;
use crate::support::clock::now_ms;

pub async fn clerk(request: Request) -> laravel::Result<StatusCode> {
    let header = |name: &str| request.header(name).unwrap_or_default();
    let body = request.content().or_abort(400)?;
    let signed = identity::is_signed(
        &Clerk::current().webhook_secret,
        header("svix-id"),
        header("svix-timestamp"),
        header("svix-signature"),
        body,
        now_ms() / 1000,
    );
    laravel::abort_unless(signed, 401)?;

    let event: Value = serde_json::from_slice(body)?;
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
            if let Some(mut user) = found(person("id")).await? {
                laravel::model::update!(user { clerk_id: None }).await?;
                identity::sign_out(user.id, None).await?;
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
