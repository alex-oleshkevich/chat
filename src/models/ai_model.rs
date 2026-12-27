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
    Deepseek,
    Xai,
    Compatible,
}

impl ProviderKind {
    pub fn default_url(self) -> Option<&'static str> {
        match self {
            Self::Openrouter => Some("https://openrouter.ai/api/v1"),
            Self::Openai => Some("https://api.openai.com/v1"),
            Self::Anthropic => Some("https://api.anthropic.com/v1"),
            Self::Deepseek => Some("https://api.deepseek.com"),
            Self::Xai => Some("https://api.x.ai/v1"),
            Self::Compatible => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Openrouter => "OpenRouter",
            Self::Openai => "OpenAI",
            Self::Anthropic => "Anthropic",
            Self::Deepseek => "DeepSeek",
            Self::Xai => "xAI",
            Self::Compatible => "Custom server",
        }
    }

    /// How the public list of OpenRouter begins the names of this maker's models.
    pub fn family(self) -> Option<&'static str> {
        match self {
            Self::Openai => Some("openai/"),
            Self::Anthropic => Some("anthropic/"),
            Self::Xai => Some("x-ai/"),
            Self::Openrouter | Self::Deepseek | Self::Compatible => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Purpose {
    Chat,
    Image,
    Video,
    Speech,
    Transcription,
    Embedding,
    Music,
}

/// Work the service gives to a model the operator chose for it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Job {
    Chat,
    Fast,
    Search,
    Image,
    ImageEdit,
    Video,
    Speech,
    Transcription,
    Embedding,
    Music,
}

impl Job {
    pub const ALL: [Self; 10] = [
        Self::Chat,
        Self::Fast,
        Self::Search,
        Self::Image,
        Self::ImageEdit,
        Self::Video,
        Self::Speech,
        Self::Transcription,
        Self::Embedding,
        Self::Music,
    ];

    pub fn purpose(self) -> Purpose {
        match self {
            Self::Chat | Self::Fast | Self::Search => Purpose::Chat,
            Self::Image | Self::ImageEdit => Purpose::Image,
            Self::Video => Purpose::Video,
            Self::Speech => Purpose::Speech,
            Self::Transcription => Purpose::Transcription,
            Self::Embedding => Purpose::Embedding,
            Self::Music => Purpose::Music,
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
    pub purpose: Purpose,
    pub sees_images: bool,
    pub uses_tools: bool,
    /// The expected price of one picture, one second of video, a minute of listening, a thousand letters read
    /// aloud or one song.
    pub unit_nano: Option<i64>,
    pub checked_at: Option<i64>,
    pub problem: Option<String>,
    #[serde(skip)]
    pub base_url: String,
    #[serde(skip)]
    pub key_cipher: Option<String>,
    #[serde(skip)]
    pub on_own_key: bool,
}

/// What a customer sees of a model. Prices stay on the server.
#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct ModelCard {
    pub id: i64,
    pub name: String,
    pub sees_images: bool,
    pub uses_tools: bool,
    /// Beside the usual model: light, usual or heavy for the plan.
    pub weight: String,
}

impl AiModel {
    pub async fn all() -> laravel::Result<Vec<Self>> {
        db::query!("SELECT * FROM available_models ORDER BY is_default DESC, created_at, id")
            .select_as()
            .await
    }

    pub async fn for_chat() -> laravel::Result<Vec<ModelCard>> {
        db::query!(
            "SELECT id, name, sees_images, uses_tools,
               CASE WHEN output_pico * 2 <= usual THEN 'light' WHEN output_pico >= usual * 2 THEN 'heavy' ELSE 'usual' END AS weight
             FROM (SELECT *, FIRST_VALUE(output_pico) OVER (ORDER BY is_default DESC, created_at, id) AS usual
                   FROM available_models WHERE purpose = 'chat')
             ORDER BY is_default DESC, created_at, id"
        )
            .select_as()
            .await
    }

    pub async fn chat_options(user_id: i64) -> laravel::Result<Vec<ModelCard>> {
        let ids = crate::actions::plans::allowed_models(user_id).await?;
        let mut models = Self::for_chat().await?;
        if ids != "[]" {
            let allowed: Vec<i64> = serde_json::from_str(&ids)?;
            models.retain(|m| allowed.contains(&m.id));
        }
        Ok(models)
    }

    pub async fn choose(user_id: i64, wanted: Option<i64>) -> laravel::Result<Self> {
        let ids = crate::actions::plans::allowed_models(user_id).await?;
        Self::pick_allowed(wanted, &ids).await
    }

    pub async fn pick(wanted: Option<i64>) -> laravel::Result<Self> {
        Self::pick_allowed(wanted, "[]").await
    }

    async fn pick_allowed(wanted: Option<i64>, ids: &str) -> laravel::Result<Self> {
        let model = db::query!("SELECT * FROM available_models WHERE purpose='chat' AND ({wanted} IS NULL OR id={wanted}) AND ({ids} = '[]' OR id IN (SELECT value FROM json_each({ids}))) ORDER BY is_default DESC, created_at, id LIMIT 1").select_one_as().await?;
        model.ok_or_else(|| {
            laravel::abort_with(
                409,
                if wanted.is_some() {
                    lang::get!("This model is no longer available. Choose another one.")
                } else {
                    lang::get!("No models are available yet.")
                },
            )
        })
    }

    pub async fn for_job(job: Job) -> laravel::Result<Self> {
        Self::job_allowed(job, "[]").await
    }

    pub async fn job_for(user_id: i64, job: Job) -> laravel::Result<Self> {
        let ids = crate::actions::plans::allowed_models(user_id).await?;
        Self::job_allowed(job, &ids).await
    }

    async fn job_allowed(job: Job, ids: &str) -> laravel::Result<Self> {
        let chosen: Option<Self> = db::query!(
            "SELECT m.* FROM model_roles r JOIN available_models m ON m.id IN (r.model_id, r.spare_id)
             WHERE r.role = {job} AND ({ids} = '[]' OR m.id IN (SELECT value FROM json_each({ids}))) ORDER BY m.id = r.model_id AND m.problem IS NULL DESC, m.problem IS NULL DESC LIMIT 1"
        )
        .select_one_as()
        .await?;
        if let Some(model) = chosen {
            return Ok(model);
        }

        let stand_in = match job {
            Job::Chat | Job::Fast => return Self::pick_allowed(None, ids).await,
            Job::ImageEdit => return Box::pin(Self::job_allowed(Job::Image, ids)).await,
            // The search runs beside the model, so the cheapest one will do.
            Job::Search => {
                db::query!(
                    "SELECT * FROM available_models WHERE kind = 'openrouter' AND purpose = 'chat' AND ({ids} = '[]' OR id IN (SELECT value FROM json_each({ids}))) ORDER BY input_pico LIMIT 1"
                )
                .select_one_as()
                .await?
            }
            _ => {
                let purpose = job.purpose();
                db::query!("SELECT * FROM available_models WHERE purpose = {purpose} AND ({ids} = '[]' OR id IN (SELECT value FROM json_each({ids}))) ORDER BY problem IS NULL DESC, id LIMIT 1")
                    .select_one_as()
                    .await?
            }
        };

        stand_in.ok_or_else(|| laravel::abort_with(409, lang::get!("This is not set up yet.")))
    }

    /// Another model of the operator's choice for the time when this one does not answer.
    pub async fn stand_in(&self, user_id: i64) -> laravel::Result<Option<Self>> {
        let id = self.id;
        let ids = crate::actions::plans::allowed_models(user_id).await?;

        db::query!(
            "SELECT m.* FROM model_roles r JOIN available_models m ON m.id IN (r.model_id, r.spare_id)
             WHERE r.role = 'chat' AND ({ids}='[]' OR m.id IN (SELECT value FROM json_each({ids}))) AND m.id <> {id} AND m.problem IS NULL ORDER BY m.id = r.model_id DESC LIMIT 1"
        )
        .select_one_as()
        .await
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

    pub fn funding(&self) -> &'static str {
        if self.on_own_key { "own_key" } else { "platform_key" }
    }

    pub fn key(&self) -> laravel::Result<Option<String>> {
        self.key_cipher.as_deref().map(crypt::decrypt_string).transpose()
    }

    pub fn target(&self) -> laravel::Result<ProviderTarget> {
        let key = self.key()?.unwrap_or_default();

        Ok(match self.kind {
            ProviderKind::Anthropic => Anthropic::with_api_key(key).base_url(&self.base_url).into(),
            ProviderKind::Openai => OpenAi::with_api_key(key).base_url(&self.base_url).into(),
            ProviderKind::Openrouter | ProviderKind::Deepseek | ProviderKind::Xai | ProviderKind::Compatible => {
                OpenAiCompatible::new(&self.base_url).api_key(key).into()
            }
        })
    }
}
