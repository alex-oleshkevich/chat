use std::fmt::Write as _;

use laravel::db;
use serde::{Deserialize, Serialize};

/// Stands in a page for the logo, so versions stay small and a new logo reaches old pages.
const LOGO: &str = "brand:logo";
const MOST_LOGOS: usize = 20;
const NO_LOGO: &str = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

/// How a workspace looks and talks. An empty field is not decided.
#[derive(Clone, Debug, Default, Serialize, Deserialize, db::FromRow)]
pub struct Brand {
    pub main: String,
    pub accent: String,
    pub words: String,
    pub background: String,
    pub font: String,
    pub voice: String,
    pub logo: String,
}

impl Brand {
    pub async fn of(workspace_id: i64) -> laravel::Result<Self> {
        Ok(db::query!(
            "SELECT main, accent, words, background, font, voice, logo FROM brands WHERE workspace_id = {workspace_id}"
        )
        .select_one_as()
        .await?
        .unwrap_or_default())
    }

    pub async fn of_chat(chat_id: i64) -> laravel::Result<Self> {
        let workspace_id = db::query!("SELECT workspace_id FROM chats WHERE id = {chat_id}")
            .scalar::<i64>()
            .await?
            .unwrap_or_default();

        Self::of(workspace_id).await
    }

    pub async fn save(&self, workspace_id: i64) -> laravel::Result<()> {
        db::query!(
            "INSERT INTO brands (workspace_id, main, accent, words, background, font, voice, logo)
             VALUES ({workspace_id}, {self.main}, {self.accent}, {self.words}, {self.background}, {self.font},
               {self.voice}, {self.logo})
             ON CONFLICT (workspace_id) DO UPDATE SET main = excluded.main, accent = excluded.accent, words = excluded.words,
               background = excluded.background, font = excluded.font, voice = excluded.voice, logo = excluded.logo"
        )
        .insert()
        .await?;

        Ok(())
    }

    pub fn colors(&self) -> Vec<&str> {
        [&self.main, &self.accent, &self.words, &self.background]
            .into_iter()
            .map(String::as_str)
            .filter(|color| !color.is_empty())
            .collect()
    }

    pub fn for_prompt(&self) -> String {
        let font = match self.font.as_str() {
            "sans" => "Inter, 'Helvetica Neue', Arial, sans-serif",
            "serif" => "Lora, Georgia, serif",
            "rounded" => "Nunito, ui-rounded, sans-serif",
            "mono" => "'JetBrains Mono', ui-monospace, monospace",
            _ => "",
        };
        let logo = if self.logo.is_empty() {
            String::new()
        } else {
            format!(
                "in a page write <img src=\"{LOGO}\" alt=\"Logo\"> where it belongs, the app puts the picture there"
            )
        };
        let mut lines = String::new();
        for (name, value) in [
            ("Main color", self.main.as_str()),
            ("Accent color", &self.accent),
            ("Text color", &self.words),
            ("Background color", &self.background),
            ("Font", font),
            ("Logo", &logo),
            ("How texts sound", &self.voice),
        ] {
            if !value.is_empty() {
                let _ = write!(lines, "\n{name}: {value}");
            }
        }

        if lines.is_empty() {
            lines
        } else {
            format!(
                "\n\nThe workspace has its own brand. Follow it in pages, drawings, pictures and texts meant for others, \
                 unless the user asks for another look:{lines}"
            )
        }
    }
}

pub async fn put_logo(html: String, workspace_id: i64) -> laravel::Result<String> {
    if !html.contains(LOGO) {
        return Ok(html);
    }
    let logo = Brand::of(workspace_id).await?.logo;

    // A page may repeat the short mark many thousand times, and every logo is large.
    let logo = if logo.is_empty() { NO_LOGO } else { &logo };

    Ok(html.replacen(LOGO, logo, MOST_LOGOS).replace(LOGO, NO_LOGO))
}

pub async fn take_logo(html: String, workspace_id: i64) -> laravel::Result<String> {
    let logo = Brand::of(workspace_id).await?.logo;

    Ok(html.replace(if logo.is_empty() { NO_LOGO } else { &logo }, LOGO))
}
