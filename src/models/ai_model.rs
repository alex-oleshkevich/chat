use laravel::ai::ProviderTarget;
use laravel::config::ai::{Anthropic, OpenAi, OpenAiCompatible};
use laravel::prelude::*;
use laravel::{crypt, db, lang};
use serde::{Deserialize, Serialize};

use crate::support::price::Price;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum ProviderKind {
    Openrouter,
    Openai,
    Anthropic,
    Compatible,
}

impl ProviderKind {
    pub fn default_url(self) -> Option<&'static str> {
        match self {
            Self::Openrouter => Some("https://openrouter.ai/api/v1"),
            Self::Openai => Some("https://api.openai.com/v1"),
            Self::Anthropic => Some("https://api.anthropic.com/v1"),
            Self::Compatible => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Openrouter => "OpenRouter",
            Self::Openai => "OpenAI",
            Self::Anthropic => "Anthropic",
            Self::Compatible => "Custom server",
        }
    }
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct AiModel {
    pub id: i64,
    pub provider_id: i64,
    pub provider_name: String,
    pub kind: ProviderKind,
    pub slug: String,
    pub name: String,
    pub input_pico: i64,
    pub output_pico: i64,
    pub cache_read_pico: i64,
    pub cache_write_pico: i64,
    pub long_after_tokens: Option<i64>,
    pub long_multiplier: i64,
    pub context_tokens: Option<i64>,
    pub max_output_tokens: Option<i64>,
    pub is_default: bool,
    #[serde(skip)]
    pub base_url: String,
    #[serde(skip)]
    pub key_cipher: Option<String>,
}

impl AiModel {
    pub async fn all() -> laravel::Result<Vec<Self>> {
        db::query!("SELECT * FROM available_models ORDER BY is_default DESC, created_at, id")
            .select_as()
            .await
    }

    pub async fn pick(wanted: Option<i64>) -> laravel::Result<Self> {
        let Some(id) = wanted else {
            let model = db::query!("SELECT * FROM available_models ORDER BY is_default DESC, created_at, id LIMIT 1")
                .select_one_as()
                .await?;

            return model.ok_or_else(|| laravel::abort_with(409, lang::get!("No models are available yet.")));
        };

        db::query!("SELECT * FROM available_models WHERE id = {id}")
            .select_one_as()
            .await?
            .ok_or_else(|| {
                laravel::abort_with(
                    409,
                    lang::get!("This model is no longer available. Choose another one."),
                )
            })
    }

    pub fn price(&self) -> Price {
        Price {
            input_pico: self.input_pico,
            output_pico: self.output_pico,
            cache_read_pico: self.cache_read_pico,
            cache_write_pico: self.cache_write_pico,
            long_after_tokens: self.long_after_tokens,
            long_multiplier: self.long_multiplier,
        }
    }

    pub fn key(&self) -> laravel::Result<Option<String>> {
        self.key_cipher.as_deref().map(crypt::decrypt_string).transpose()
    }

    pub fn target(&self) -> laravel::Result<ProviderTarget> {
        let key = self.key()?.unwrap_or_default();

        Ok(match self.kind {
            ProviderKind::Anthropic => Anthropic::with_api_key(key).base_url(&self.base_url).into(),
            ProviderKind::Openai => OpenAi::with_api_key(key).base_url(&self.base_url).into(),
            ProviderKind::Openrouter | ProviderKind::Compatible => {
                OpenAiCompatible::new(&self.base_url).api_key(key).into()
            }
        })
    }
}
