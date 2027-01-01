use laravel::ai::{self, Schema};
use laravel::prelude::*;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::actions::charges::{self, Work};
use crate::actions::own_keys;
use crate::models::{AiModel, Job};
use crate::support::clean::without_nul;
use crate::support::price::estimate_tokens;

pub const TITLE: &str =
    "Give this chat a title: two to six words in the language of the question, no quotes, no full stop.";

#[derive(Clone, Debug, Serialize, Deserialize, Schema)]
pub struct Titled {
    pub title: String,
}

const MOST_TOKENS: u32 = 4_000;

/// Asks the model for small jobs and gets a filled form back.
pub async fn ask<T>(work: &Work<'_>, instructions: &str, text: &str) -> laravel::Result<T>
where
    T: Schema + Serialize + DeserializeOwned + Clone + Send + Sync + 'static,
{
    ask_model(
        work,
        AiModel::for_job(Job::Fast).await?,
        MOST_TOKENS,
        instructions,
        text,
    )
    .await
}

pub async fn ask_model<T>(
    work: &Work<'_>,
    model: AiModel,
    most_tokens: u32,
    instructions: &str,
    text: &str,
) -> laravel::Result<T>
where
    T: Schema + Serialize + DeserializeOwned + Clone + Send + Sync + 'static,
{
    let model = own_keys::prefer(work.user.id, model).await?;
    let price = model.price();
    let most = price.cost_nano(&ai::Usage {
        input_tokens: estimate_tokens(instructions.chars().count() + text.chars().count()) * 2,
        output_tokens: u64::from(most_tokens) * 2,
        ..ai::Usage::default()
    });

    let hold = charges::hold(work, &model, most).await?;
    let answer = ai::agent(instructions)
        .output::<T>()
        .prompt(text)
        .provider(model.target()?)
        .model(model.slug.as_str())
        .max_tokens(most_tokens)
        .timeout(2.minutes())
        .await;
    match answer {
        Ok(answer) => {
            let tokens = i64::try_from(answer.usage.input_tokens + answer.usage.output_tokens)?;
            hold.paid("tokens", tokens, Some(price.cost_nano(&answer.usage)))
                .await?;

            Ok(serde_json::from_value(without_nul(serde_json::to_value(
                &answer.output,
            )?))?)
        }
        Err(error) => {
            hold.free("error").await?;

            Err(error)
        }
    }
}
