use laravel::{db, lang, task};
use serde::{Deserialize, Serialize};

use crate::actions::push;
use crate::support::clock::now_ms;

const BODY_CHARS: usize = 300;

pub struct Notice<'a> {
    pub workspace_id: i64,
    pub user_id: i64,
    pub kind: Kind,
    pub title: &'a str,
    pub body: &'a str,
    pub link: &'a str,
    /// The thing the notice is about. A second notice about it replaces the first.
    pub reference: Option<String>,
    /// The person must decide something.
    pub needs: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Answer,
    Ask,
    Loop,
    Money,
    Team,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Answer => "answer",
            Self::Ask => "ask",
            Self::Loop => "loop",
            Self::Money => "money",
            Self::Team => "team",
        }
    }
}

/// What a person wants to hear about on their devices.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Wishes {
    pub answer: bool,
    pub ask: bool,
    #[serde(rename = "loop")]
    pub loops: bool,
    pub money: bool,
    pub team: bool,
    /// Show the text before the device is unlocked.
    pub show_text: bool,
    /// Hours of silence like 22:00 and 08:00, both empty when there are none.
    pub quiet_from: String,
    pub quiet_to: String,
    pub timezone: String,
}

impl Default for Wishes {
    fn default() -> Self {
        Self {
            answer: true,
            ask: true,
            loops: true,
            money: true,
            team: true,
            show_text: false,
            quiet_from: String::new(),
            quiet_to: String::new(),
            timezone: "UTC".to_owned(),
        }
    }
}

impl Wishes {
    pub async fn of(user_id: i64) -> laravel::Result<Self> {
        let saved = db::query!("SELECT notify FROM users WHERE id = {user_id}")
            .scalar::<String>()
            .await?
            .unwrap_or_default();

        Ok(serde_json::from_str(&saved).unwrap_or_default())
    }

    fn wants(&self, kind: Kind) -> bool {
        match kind {
            Kind::Answer => self.answer,
            Kind::Ask => self.ask,
            Kind::Loop => self.loops,
            Kind::Money => self.money,
            Kind::Team => self.team,
        }
    }

    fn is_quiet(&self, clock: &str) -> bool {
        let (from, to) = (self.quiet_from.as_str(), self.quiet_to.as_str());
        if from.is_empty() || to.is_empty() || from == to {
            return false;
        }

        if from < to {
            (from..to).contains(&clock)
        } else {
            clock >= from || clock < to
        }
    }
}

pub async fn tell(notice: Notice<'_>) -> laravel::Result<()> {
    let Notice {
        workspace_id,
        user_id,
        kind,
        title,
        body,
        link,
        reference,
        needs,
    } = notice;
    let (name, now) = (kind.as_str(), now_ms());
    let is_whole = body.chars().count() <= BODY_CHARS;
    let body: String = body.chars().take(BODY_CHARS).collect();

    db::query!(
        "INSERT INTO notices (workspace_id, user_id, kind, title, body, link, ref, needs, created_at)
         VALUES ({workspace_id}, {user_id}, {name}, {title}, {body}, {link}, {reference}, {needs}, {now})
         ON CONFLICT (user_id, ref) WHERE ref IS NOT NULL DO UPDATE SET title = excluded.title, body = excluded.body,
           link = excluded.link, needs = excluded.needs, read_at = NULL, done_at = NULL, created_at = excluded.created_at"
    )
    .insert()
    .await?;

    let wishes = Wishes::of(user_id).await?;
    let clock = laravel::now()
        .in_tz(&wishes.timezone)
        .map(|now| now.strftime("%H:%M").to_string())
        .unwrap_or_default();
    if wishes.wants(kind) && !wishes.is_quiet(&clock) {
        let locked = if needs {
            lang::get!("Something needs your decision.").to_string()
        } else {
            lang::get!("There is news for you.").to_string()
        };
        let message = push::Message {
            title: if wishes.show_text {
                title.to_owned()
            } else {
                laravel::config().app.name.clone()
            },
            body: if wishes.show_text { body } else { locked },
            link: link.to_owned(),
            unread: news(user_id).await?.len(),
            // Nobody should say yes to words they were not shown, or to a loop, whose chat an app cannot open.
            answers: wishes.show_text && is_whole && needs && kind == Kind::Ask && link.starts_with("/c/"),
            reference,
        };
        task::background(async move { push::send(user_id, &message).await })?;
    }

    Ok(())
}

/// The question behind this notice is answered, wherever that happened.
pub async fn done(reference: &str) -> laravel::Result<()> {
    let now = now_ms();

    db::query!(
        "UPDATE notices SET done_at = {now}, read_at = coalesce(read_at, {now}) WHERE ref = {reference} AND done_at IS NULL"
    )
    .update()
    .await?;

    Ok(())
}

/// The page is gone, so nothing may lead to it.
pub async fn forget(page: &str) -> laravel::Result<()> {
    db::query!(
        "DELETE FROM notices WHERE link = {page} OR substr(link, 1, length({page}) + 1) IN ({page} || '?', {page} || '#')"
    )
    .delete()
    .await?;

    Ok(())
}

/// Where everything leads that the person has not seen or decided yet.
pub async fn news(user_id: i64) -> laravel::Result<Vec<String>> {
    db::query!(
        "SELECT link FROM notices
         WHERE user_id = {user_id} AND ((needs = 1 AND done_at IS NULL) OR (needs = 0 AND read_at IS NULL))"
    )
    .select()
    .await?
    .iter()
    .map(|row| row.try_get("link"))
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_hours_may_pass_midnight() {
        let night = Wishes {
            quiet_from: "22:00".to_owned(),
            quiet_to: "08:00".to_owned(),
            ..Wishes::default()
        };

        assert!(night.is_quiet("23:30") && night.is_quiet("07:59"));
        assert!(!night.is_quiet("08:00") && !night.is_quiet("12:00"));
        assert!(!Wishes::default().is_quiet("03:00"));
    }
}
