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
    /// Answers those whose plan is used up.
    Free,
    Search,
    /// Searches and reads for a deep research. The report is written by the model of the chat.
    Research,
    Image,
    ImageEdit,
    Video,
    Speech,
    Transcription,
    Embedding,
    Music,
}

impl Job {
    pub const ALL: [Self; 12] = [
        Self::Chat,
        Self::Fast,
        Self::Free,
        Self::Search,
        Self::Research,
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
            Self::Chat | Self::Fast | Self::Free | Self::Search | Self::Research => Purpose::Chat,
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
    /// Open to people.
    pub featured: bool,
    pub purpose: Purpose,
    pub sees_images: bool,
    pub uses_tools: bool,
    /// Can be asked to think longer before it answers.
    pub thinks: bool,
    /// The expected price of one picture, one second of video, a minute of listening, a thousand letters read
    /// aloud or one song.
    pub unit_nano: Option<i64>,
    /// The seconds of video it can make, as a JSON list. Without it any length is asked for.
    #[serde(skip)]
    pub lengths: Option<String>,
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
    pub thinks: bool,
    pub maker: String,
    /// Always true: installed mobile apps look at it.
    pub featured: bool,
    /// Stands in the short list of this person.
    pub shown: bool,
    /// New chats of this person start with it.
    pub main: bool,
    /// How many times more an ordinary answer takes from the plan than one of the first model.
    pub weight: f64,
}

/// The pages of a research do not fit into less.
pub const RESEARCH_CONTEXT: i64 = 100_000;

/// Tokens of an ordinary answer, as measured on real chats in December 2026. The question holds the instructions,
/// the tools and the talk so far, with what comes from the cache counted at its lower price.
const TYPICAL_QUESTION: i64 = 9000;
const TYPICAL_ANSWER: i64 = 800;

impl AiModel {
    /// What an ordinary answer costs us.
    pub fn typical_nano(&self) -> i64 {
        (TYPICAL_QUESTION * self.input_pico + TYPICAL_ANSWER * self.output_pico) / 1000
    }

    /// What the operator chooses from: the models open to people and those that can be opened.
    pub async fn all() -> laravel::Result<Vec<Self>> {
        db::query!(
            "SELECT * FROM available_models WHERE featured OR problem IS NULL ORDER BY is_default DESC, name, id"
        )
        .select_as()
        .await
    }

    /// Every model the operator opened for chats.
    pub async fn for_chat(user_id: Option<i64>) -> laravel::Result<Vec<ModelCard>> {
        db::query!(
            "WITH chat AS (SELECT m.*, {TYPICAL_QUESTION} * input_pico + {TYPICAL_ANSWER} * output_pico AS answer,
                 c.model_id IS NOT NULL AS main, coalesce(p.shown, true) OR c.model_id IS NOT NULL AS shown
               FROM available_models m
               LEFT JOIN model_picks p ON p.user_id = {user_id} AND p.model_id = m.id
               LEFT JOIN model_choices c ON c.user_id = {user_id} AND c.role = 'chat' AND c.model_id = m.id
               WHERE m.purpose = 'chat' AND m.featured)
             SELECT id, name, CASE kind WHEN 'openrouter' THEN ltrim(substr(slug, 1, greatest(strpos(slug, '/') - 1, 0)), '~') ELSE '' END AS maker,
               featured, shown, main, sees_images, uses_tools, thinks,
               round(1.0 * answer / greatest(FIRST_VALUE(answer) OVER (ORDER BY is_default DESC, created_at, id), 1), 1)::float8 AS weight
             FROM chat
             WHERE NOT EXISTS (SELECT 1 FROM model_roles r WHERE r.role = 'free' AND id IN (r.model_id, r.spare_id))
             ORDER BY is_default DESC, created_at, id"
        )
        .select_as()
        .await
    }

    /// A free model has a limit and a consent of its own, so it is never picked like the others.
    pub async fn pick(wanted: Option<i64>) -> laravel::Result<Self> {
        let model = db::query!(
            "SELECT * FROM available_models WHERE purpose = 'chat' AND featured AND id = coalesce({wanted}, id)
               AND NOT EXISTS (SELECT 1 FROM model_roles r WHERE r.role = 'free' AND id IN (r.model_id, r.spare_id))
             ORDER BY is_default DESC, created_at, id LIMIT 1"
        )
        .select_one_as()
        .await?;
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
        if job == Job::Chat
            && let Ok(first) = Self::pick(None).await
            && first.problem.is_none()
        {
            return Ok(first);
        }
        let chosen: Option<Self> = db::query!(
            "SELECT m.* FROM model_roles r JOIN available_models m ON m.id IN (r.model_id, r.spare_id)
             WHERE r.role = {job} ORDER BY m.id = r.model_id AND m.problem IS NULL DESC, m.problem IS NULL DESC LIMIT 1"
        )
        .select_one_as()
        .await?;
        if let Some(model) = chosen {
            return Ok(model);
        }

        let stand_in = match job {
            Job::Chat | Job::Fast => return Self::pick(None).await,
            Job::ImageEdit => return Box::pin(Self::for_job(Job::Image)).await,
            // The search runs beside the model, so the cheapest one will do.
            Job::Search => {
                db::query!(
                    "SELECT * FROM available_models WHERE kind = 'openrouter' AND purpose = 'chat' AND featured AND input_pico > 0 ORDER BY input_pico LIMIT 1"
                )
                .select_one_as()
                .await?
            }
            // A research reads a great deal, so it never falls to the usual model, which may be dear.
            Job::Research => {
                db::query!(
                    "SELECT * FROM available_models WHERE purpose = 'chat' AND featured AND problem IS NULL AND uses_tools
                       AND coalesce(context_tokens, {RESEARCH_CONTEXT}) >= {RESEARCH_CONTEXT} AND slug NOT ILIKE '%:free'
                     ORDER BY id IN (SELECT model_id FROM model_roles WHERE role = 'fast') DESC, input_pico, id LIMIT 1"
                )
                .select_one_as()
                .await?
            }
            _ => {
                let purpose = job.purpose();
                db::query!("SELECT * FROM available_models WHERE purpose = {purpose} AND featured ORDER BY problem IS NULL DESC, id LIMIT 1")
                    .select_one_as()
                    .await?
            }
        };

        stand_in.ok_or_else(|| laravel::abort_with(409, lang::get!("This is not set up yet.")))
    }

    /// Another model of the operator's choice for the time when this one does not answer.
    pub async fn stand_in(&self, job: Job) -> laravel::Result<Option<Self>> {
        let id = self.id;

        db::query!(
            "SELECT m.* FROM available_models m LEFT JOIN model_roles r ON r.role = {job}
             WHERE (m.id IN (r.model_id, r.spare_id) OR ({job} = 'chat' AND m.is_default))
               AND m.id <> {id} AND m.problem IS NULL ORDER BY ({job} = 'chat' AND m.is_default) DESC, m.id = r.model_id DESC LIMIT 1"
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
