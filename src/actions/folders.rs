use laravel::{db, lang};
use serde::Serialize;

use crate::actions::memory::{self, MOST};
use crate::support::clock::now_ms;
use crate::support::turn;

/// What is known only inside one folder.
#[derive(Clone, Debug, Default, Serialize, db::FromRow)]
pub struct FolderMemory {
    pub text: String,
    /// The chats of the folder also know the memory for all chats. Nothing goes the other way.
    pub sees_common: bool,
    pub updated_at: i64,
}

impl FolderMemory {
    pub async fn of(folder_id: i64) -> laravel::Result<Self> {
        Ok(db::query!(
            "SELECT memory AS text, sees_common, memory_at AS updated_at FROM folders WHERE id = {folder_id}"
        )
        .select_one_as::<Self>()
        .await?
        .unwrap_or_default())
    }

    /// False when a line was added after this memory was read, so that the line is not lost.
    pub async fn save(&self, folder_id: i64) -> laravel::Result<bool> {
        let (text, sees_common, known) = (&self.text, self.sees_common, self.updated_at);
        let now = now_ms().max(known + 1);

        let saved = db::query!(
            "UPDATE folders SET memory = {text}, sees_common = {sees_common}, memory_at = {now}
             WHERE id = {folder_id} AND memory_at = {known}"
        )
        .update()
        .await?;

        Ok(saved > 0)
    }
}

pub async fn remember(folder_id: i64, line: &str) -> laravel::Result<()> {
    let line = line.replace('\0', "").split_whitespace().collect::<Vec<_>>().join(" ");
    laravel::abort_if(line.is_empty(), 422)?;
    if memory::holds(&FolderMemory::of(folder_id).await?.text, &line) {
        return Ok(());
    }
    let (now, most) = (now_ms(), MOST as i64);

    let added = db::query!(
        "UPDATE folders SET memory = ltrim(rtrim(memory, chr(10) || chr(13) || ' ') || chr(10) || {line}, chr(10)),
           memory_at = greatest({now}, memory_at + 1)
         WHERE id = {folder_id} AND length(memory) + length({line}) < {most}"
    )
    .update()
    .await?;
    if added == 0 {
        laravel::abort!(422, "{}", lang::get!("The memory is full. Delete something first."));
    }

    Ok(())
}

pub async fn forget(folder_id: i64, words: &str) -> laravel::Result<()> {
    let mut known = FolderMemory::of(folder_id).await?;
    known.text = memory::without(&known.text, words)?;
    if !known.save(folder_id).await? {
        laravel::abort!(409, "The memory has just changed. Try again.");
    }

    Ok(())
}

/// Where a chat keeps what it learns.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Place {
    /// The memory of the person for all chats.
    Common,
    Folder {
        id: i64,
        name: String,
    },
    /// The words here came from a folder, and the only memory within reach is outside of it.
    Nowhere,
}

impl Place {
    /// The place of a chat for the person who talks in it.
    pub async fn of(chat_id: i64, user_id: i64, unattended: bool) -> laravel::Result<Self> {
        let found: Option<(Option<i64>, String, bool, bool)> = db::query!(
            "SELECT c.folder_id, coalesce(f.name, '') AS name, c.user_id = {user_id} AS mine, c.apart
             FROM chats c LEFT JOIN folders f ON f.id = c.folder_id WHERE c.id = {chat_id}"
        )
        .select_one_as()
        .await?;

        Ok(match found {
            Some((Some(id), name, true, _)) => Self::Folder { id, name },
            Some((None, _, _, false)) => Self::Common,
            Some((None, _, true, true)) if !unattended => Self::Common,
            _ => Self::Nowhere,
        })
    }
}

/// The memory of the folder for the chats inside it. Other people in a shared chat could ask the model to repeat it.
pub async fn for_prompt(chat_id: i64) -> laravel::Result<String> {
    let text = db::query!(
        "SELECT f.memory FROM chats c JOIN folders f ON f.id = c.folder_id
         WHERE c.id = {chat_id} AND trim(f.memory) <> '' AND NOT EXISTS (SELECT 1 FROM chat_members s WHERE s.chat_id = c.id)"
    )
    .scalar::<String>()
    .await?;

    Ok(text
        .map(|text| {
            format!(
                "\n\nWhat the person keeps in the memory of the folder this chat is in. It goes before the memory for all chats. \
                 Use it when it matters and do not repeat it back:\n{text}"
            )
        })
        .unwrap_or_default())
}

/// A model may open a file that is in its chat, in its folder or behind no border. Its address alone is not enough.
pub async fn may_open_file(chat_id: i64, file_id: i64) -> laravel::Result<bool> {
    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM chats c JOIN files f ON f.id = {file_id} WHERE c.id = {chat_id} AND (
           f.chat_id = c.id
           OR EXISTS (SELECT 1 FROM message_files t JOIN messages m ON m.id = t.message_id WHERE t.file_id = f.id AND m.chat_id = c.id)
           OR EXISTS (SELECT 1 FROM file_borders b WHERE b.file_id = f.id AND b.folder_id = c.folder_id)
           OR EXISTS (SELECT 1 FROM message_files t JOIN messages m ON m.id = t.message_id JOIN chats o ON o.id = m.chat_id
             WHERE t.file_id = f.id AND o.folder_id = c.folder_id AND o.user_id = c.user_id AND o.deleted_at IS NULL)
           OR NOT EXISTS (SELECT 1 FROM file_borders b WHERE b.file_id = f.id)))"
    )
    .scalar::<bool>()
    .await?;

    Ok(found.unwrap_or(false))
}

/// The same for an artifact. The person may also have opened it beside this chat.
pub async fn may_open_artifact(chat_id: i64, artifact_id: i64) -> laravel::Result<bool> {
    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM chats c JOIN artifacts a ON a.id = {artifact_id} WHERE c.id = {chat_id} AND (
           a.chat_id = c.id
           OR EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND m.pointed::json ->> 'artifact' = a.uid)
           OR (NOT a.apart AND EXISTS (SELECT 1 FROM artifact_borders b WHERE b.artifact_id = a.id AND b.folder_id = c.folder_id))
           OR NOT EXISTS (SELECT 1 FROM artifact_borders b WHERE b.artifact_id = a.id)))"
    )
    .scalar::<bool>()
    .await?;

    Ok(found.unwrap_or(false))
}

pub async fn is_answering(folder_id: i64) -> laravel::Result<bool> {
    let found = db::query!(
        "SELECT EXISTS (SELECT 1 FROM messages m JOIN chats c ON c.id = m.chat_id
           WHERE c.folder_id = {folder_id} AND m.status = 'streaming')"
    )
    .scalar::<bool>()
    .await?;

    Ok(found.unwrap_or(false))
}

/// The rules and the memory go away. The chats, tasks and files stay with the person, behind the same border.
pub async fn delete(folder_id: i64) -> laravel::Result<()> {
    turn::write(async |_| {
        db::query!("UPDATE chats SET apart = true WHERE folder_id = {folder_id}")
            .update()
            .await?;
        db::query!(
            "UPDATE files SET apart = true WHERE id IN (SELECT file_id FROM folder_files WHERE folder_id = {folder_id})"
        )
        .update()
        .await?;
        db::query!("DELETE FROM folders WHERE id = {folder_id}")
            .delete()
            .await?;

        Ok(())
    })
    .await
}

/// A file taken out of the folder is not shown to all other chats by that.
pub async fn take_out(folder_id: i64, uid: &str) -> laravel::Result<()> {
    turn::write(async |_| {
        db::query!(
            "UPDATE files SET apart = true WHERE uid = {uid} AND id IN (SELECT file_id FROM folder_files WHERE folder_id = {folder_id})"
        )
        .update()
        .await?;
        db::query!(
            "DELETE FROM folder_files WHERE folder_id = {folder_id} AND file_id = (SELECT id FROM files WHERE uid = {uid})"
        )
        .delete()
        .await?;

        Ok(())
    })
    .await
}

#[derive(db::FromRow)]
pub struct Kept {
    pub name: String,
    pub instructions: String,
    pub memory: String,
}

/// What was written about every folder, for the archive of the person.
pub async fn written(user_id: i64, workspace_id: i64) -> laravel::Result<Vec<Kept>> {
    db::query!(
        "SELECT name, instructions, memory FROM folders WHERE user_id = {user_id} AND workspace_id = {workspace_id}
           AND (instructions <> '' OR memory <> '') ORDER BY created_at, id"
    )
    .select_as()
    .await
}
