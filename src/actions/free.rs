use laravel::db;
use serde::Serialize;

use crate::actions::chats;
use crate::models::{AiModel, Job};
use crate::support::clock::{DAY_MS, now_ms};

/// The free answers of a person whose plan is used up.
#[derive(Serialize)]
pub struct Offer {
    model: Who,
    agreed: bool,
    left: i64,
}

#[derive(Serialize)]
struct Who {
    name: String,
    sees_images: bool,
    uses_tools: bool,
}

/// Nothing when the operator has not chosen a free model.
pub async fn offer(user_id: i64) -> laravel::Result<Option<Offer>> {
    let Some(model) = chosen().await? else {
        return Ok(None);
    };

    Ok(Some(Offer {
        model: Who {
            name: model.name,
            sees_images: model.sees_images,
            uses_tools: model.uses_tools,
        },
        agreed: agreed(user_id).await?,
        left: left(user_id).await?,
    }))
}

/// Free models learn from what they get, so they need the yes of everybody whose words are in the chat.
pub async fn model(user_id: i64, chat_id: i64) -> laravel::Result<Option<AiModel>> {
    let allowed = agreed(user_id).await? && left(user_id).await? > 0 && !chats::has_several_authors(chat_id).await?;

    if allowed { chosen().await } else { Ok(None) }
}

pub async fn agree(user_id: i64, yes: bool) -> laravel::Result<()> {
    let now = now_ms();
    db::query!("UPDATE users SET free_agreed_at = CASE WHEN {yes} THEN {now} END WHERE id = {user_id}")
        .update()
        .await?;

    Ok(())
}

pub async fn agreed(user_id: i64) -> laravel::Result<bool> {
    let agreed = db::query!("SELECT free_agreed_at IS NOT NULL FROM users WHERE id = {user_id}")
        .scalar::<bool>()
        .await?;

    Ok(agreed.unwrap_or(false))
}

/// A model that got a price answers nobody for free.
async fn chosen() -> laravel::Result<Option<AiModel>> {
    let job = Job::Free;

    db::query!(
        "SELECT m.* FROM model_roles r JOIN available_models m ON m.id IN (r.model_id, r.spare_id)
         WHERE r.role = {job} AND m.problem IS NULL AND m.input_pico = 0 AND m.output_pico = 0
         ORDER BY m.id = r.model_id DESC LIMIT 1"
    )
    .select_one_as()
    .await
}

/// The day begins at midnight in UTC, as it does for the limits of OpenRouter.
async fn left(user_id: i64) -> laravel::Result<i64> {
    let now = now_ms();
    let since = now - now.rem_euclid(DAY_MS);
    let left = db::query!(
        "SELECT free_answers - (SELECT count(*) FROM usage_calls
           WHERE user_id = {user_id} AND funding = 'free' AND status <> 'void' AND created_at >= {since}) FROM platform"
    )
    .scalar::<i64>()
    .await?;

    Ok(left.unwrap_or(0).max(0))
}
