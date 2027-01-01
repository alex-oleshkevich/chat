use laravel::{db, lang};
use serde::Serialize;

use crate::models::{Seat, User};
use crate::support::clock::now_ms;

pub const MOST: usize = 20_000;
pub const MOST_INSTRUCTIONS: usize = 6_000;

/// One text the person reads and edits as a whole. The models add lines to it when they are asked to.
#[derive(Clone, Debug, Default, Serialize, db::FromRow)]
pub struct Memory {
    pub text: String,
    /// How the person wants to be answered.
    pub instructions: String,
    pub updated_at: i64,
}

impl Memory {
    pub async fn of(user: &User, seat: &Seat) -> laravel::Result<Self> {
        let (user_id, workspace_id) = (user.id, seat.workspace_id);

        Ok(db::query!(
            "SELECT text, instructions, updated_at FROM memories WHERE user_id = {user_id} AND workspace_id = {workspace_id}"
        )
        .select_one_as::<Self>()
        .await?
        .unwrap_or_default())
    }

    /// Takes the place of the memory this one was read from. A line that was added in between is not lost.
    pub async fn save(&self, user: &User, seat: &Seat) -> laravel::Result<i64> {
        let (user_id, workspace_id, known) = (user.id, seat.workspace_id, self.updated_at);
        let (text, instructions) = (self.text.replace('\0', ""), self.instructions.replace('\0', ""));
        let now = now_ms().max(known + 1);

        let saved = db::query!(
            "INSERT INTO memories (user_id, workspace_id, text, instructions, updated_at)
             VALUES ({user_id}, {workspace_id}, {text}, {instructions}, {now})
             ON CONFLICT (user_id, workspace_id) DO UPDATE SET text = excluded.text, instructions = excluded.instructions,
               updated_at = excluded.updated_at WHERE memories.updated_at = {known}"
        )
        .update()
        .await?;
        if saved == 0 {
            laravel::abort!(
                409,
                "{}",
                lang::get!(
                    "The memory has changed in another place. Copy your text, open this page again and paste it."
                )
            );
        }

        Ok(now)
    }
}

pub async fn add(user: &User, seat: &Seat, line: &str) -> laravel::Result<()> {
    let line = line.replace('\0', "").split_whitespace().collect::<Vec<_>>().join(" ");
    laravel::abort_if(line.is_empty(), 422)?;
    if holds(&Memory::of(user, seat).await?.text, &line) {
        return Ok(());
    }
    let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());
    let most = MOST as i64;

    let added = db::query!(
        "INSERT INTO memories (user_id, workspace_id, text, updated_at) VALUES ({user_id}, {workspace_id}, {line}, {now})
         ON CONFLICT (user_id, workspace_id) DO UPDATE
           SET text = ltrim(rtrim(memories.text, chr(10) || chr(13) || ' ') || chr(10) || excluded.text, chr(10)),
             updated_at = greatest(excluded.updated_at, memories.updated_at + 1)
           WHERE length(memories.text) + length(excluded.text) < {most}"
    )
    .update()
    .await?;
    if added == 0 {
        laravel::abort!(422, "{}", lang::get!("The memory is full. Delete something first."));
    }

    Ok(())
}

/// An answer written anew remembers the same thing again.
pub fn holds(text: &str, line: &str) -> bool {
    let bare = |line: &str| {
        line.trim_start_matches(|sign: char| sign.is_whitespace() || "-*•".contains(sign))
            .trim_end_matches(|sign: char| sign.is_whitespace() || sign == '.')
            .to_lowercase()
    };

    text.lines().any(|known| bare(known) == bare(line))
}

/// Takes these words out of the memory. They must stand there once, so that nothing else goes with them.
pub async fn forget(user: &User, seat: &Seat, words: &str) -> laravel::Result<()> {
    let mut memory = Memory::of(user, seat).await?;
    memory.text = without(&memory.text, words)?;
    memory.save(user, seat).await?;

    Ok(())
}

pub async fn ensure_holds(user: &User, seat: &Seat, words: &str) -> laravel::Result<()> {
    without(&Memory::of(user, seat).await?.text, words).map(drop)
}

pub fn without(text: &str, words: &str) -> laravel::Result<String> {
    let words = words.trim();
    let mut places = text.match_indices(words);
    let (Some((start, _)), None, false) = (places.next(), places.next(), words.is_empty()) else {
        laravel::abort!(
            422,
            "Copy the words exactly as they stand in the memory, enough of them to be there only once."
        );
    };
    let end = start + words.len();
    let line_start = text[..start].rfind('\n').map_or(0, |at| at + 1);
    let line_end = text[end..].find('\n').map_or(text.len(), |at| end + at + 1);
    let is_empty = |rest: &str| rest.chars().all(|sign| sign.is_whitespace() || "-*•".contains(sign));

    Ok(
        if is_empty(&text[line_start..start]) && is_empty(&text[end..line_end]) {
            format!("{}{}", &text[..line_start], &text[line_end..])
        } else {
            format!("{}{}", &text[..start], &text[end..])
        },
    )
}

/// The part of the instructions that is about the person. Other people in a shared chat could ask the model to repeat it, so
/// it is empty there. A temporary chat gets only the wishes about the answers, and so does a folder that is closed to the memory.
pub async fn for_prompt(chat_id: i64) -> laravel::Result<String> {
    let found = db::query!(
        "SELECT m.instructions, CASE WHEN u.memory_on AND NOT c.temporary AND coalesce(f.sees_common, true) THEN m.text ELSE '' END AS text
         FROM chats c JOIN users u ON u.id = c.user_id LEFT JOIN folders f ON f.id = c.folder_id
         JOIN memories m ON m.user_id = c.user_id AND m.workspace_id = c.workspace_id
         WHERE c.id = {chat_id} AND NOT EXISTS (SELECT 1 FROM chat_members s WHERE s.chat_id = c.id)"
    )
    .select_one_as::<(String, String)>()
    .await?;
    let (instructions, text) = found.unwrap_or_default();

    Ok(told(&instructions, &text))
}

/// The same for a chat that is about to begin.
pub async fn for_new_chat(user: &User, seat: &Seat) -> laravel::Result<String> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let found = db::query!(
        "SELECT m.instructions, CASE WHEN u.memory_on THEN m.text ELSE '' END AS text
         FROM memories m JOIN users u ON u.id = m.user_id WHERE m.user_id = {user_id} AND m.workspace_id = {workspace_id}"
    )
    .select_one_as::<(String, String)>()
    .await?;
    let (instructions, text) = found.unwrap_or_default();

    Ok(told(&instructions, &text))
}

fn told(instructions: &str, text: &str) -> String {
    let mut prompt = String::new();
    if !instructions.trim().is_empty() {
        prompt.push_str(
            "\n\nHow the person wants to be answered in every chat. The rules of the folder and what they say in this chat go first:\n",
        );
        prompt.push_str(instructions);
    }
    if !text.trim().is_empty() {
        prompt.push_str(
            "\n\nWhat the person keeps in the memory for all chats. Use it when it matters and do not repeat it back:\n",
        );
        prompt.push_str(text);
    }

    prompt
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_line_is_known_in_any_dress() {
        let text = "- Любит зелёный чай.\n* Has a cat";

        for known in ["любит зелёный чай", "Любит зелёный чай.", "- Has a cat"] {
            assert!(holds(text, known), "{known}");
        }
        for new in ["Любит чай", "Has a cat, Tom"] {
            assert!(!holds(text, new), "{new}");
        }
    }

    #[test]
    fn forgetting_takes_only_what_was_named() {
        let text = "- Lives in Gdansk\n- Has a cat, Tom\n- Has a dog";

        assert_eq!(
            without(text, "Lives in Gdansk").unwrap(),
            "- Has a cat, Tom\n- Has a dog"
        );
        assert_eq!(
            without(text, "- Has a dog").unwrap(),
            "- Lives in Gdansk\n- Has a cat, Tom\n"
        );
        assert_eq!(
            without(text, ", Tom").unwrap(),
            "- Lives in Gdansk\n- Has a cat\n- Has a dog"
        );
        for unclear in ["Has a", "Has a bird", " "] {
            assert!(without(text, unclear).is_err(), "{unclear}");
        }
    }
}
