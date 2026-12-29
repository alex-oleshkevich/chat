use std::path::Path;

use laravel::db;

use crate::actions::{files, forks, notices, voice};
use crate::support::clock::{DAY_MS, now_ms};

const JOURNAL_MS: i64 = 10 * 60 * 1000;

pub async fn prune_journal() -> laravel::Result<()> {
    let before = now_ms() - JOURNAL_MS;

    db::query!(
        "DELETE FROM chat_events WHERE created_at < {before}
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = chat_events.chat_id AND m.status = 'streaming')"
    )
    .delete()
    .await?;

    Ok(())
}

pub async fn empty_trash() -> laravel::Result<()> {
    let before = now_ms() - 30 * DAY_MS;

    let gone: Vec<String> = db::query!("SELECT uid FROM files WHERE deleted_at < {before}")
        .select()
        .await?
        .iter()
        .map(|row| row.try_get("uid"))
        .collect::<Result<_, _>>()?;
    for uid in gone {
        files::erase(&uid).await?;
    }

    db::transaction(async |_| {
        // What these chats made outlives them, and so does the border of their folder.
        db::query!(
            "UPDATE files SET apart = 1 WHERE chat_id IN (SELECT id FROM chats WHERE deleted_at < {before} AND (folder_id IS NOT NULL OR apart))"
        )
        .update()
        .await?;
        db::query!(
            "UPDATE artifacts SET apart = 1 WHERE chat_id IN (SELECT id FROM chats WHERE deleted_at < {before} AND (folder_id IS NOT NULL OR apart))"
        )
        .update()
        .await?;
        forks::pass_on(before).await?;
        db::query!("DELETE FROM messages WHERE chat_id IN (SELECT id FROM chats WHERE deleted_at < {before})")
            .delete()
            .await?;
        db::query!("DELETE FROM artifacts WHERE deleted_at < {before}")
            .delete()
            .await?;
        db::query!(
            "DELETE FROM loops WHERE deleted_at < {before} OR chat_id IN (SELECT id FROM chats WHERE deleted_at < {before})"
        )
        .delete()
        .await?;
        // What was started from a skill of another person still has to tell that person's addresses from its own.
        db::query!(
            "DELETE FROM skills WHERE deleted_at < {before} AND NOT (taken_from IS NOT NULL AND EXISTS (
               SELECT 1 FROM chats c WHERE c.workspace_id = skills.workspace_id AND c.strange = 1
                 AND coalesce(c.deleted_at, {before}) >= {before}))"
        )
            .delete()
            .await?;
        db::query!("DELETE FROM chats WHERE deleted_at < {before}")
            .delete()
            .await?;

        Ok(())
    })
    .await
}

/// Temporary chats nobody wrote to for a day, and those their person deleted.
pub async fn forget_temporary() -> laravel::Result<()> {
    let (now, before) = (now_ms(), now_ms() - DAY_MS);
    // From here on nobody can write to the chat or keep it.
    db::query!(
        "UPDATE chats SET deleted_at = {now} WHERE temporary AND deleted_at IS NULL AND updated_at < {before}
           AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = chats.id AND m.status = 'streaming')"
    )
    .update()
    .await?;
    // A video that is being made is paid for when it is ready.
    let over: Vec<(i64, String)> = db::query!(
        "SELECT id, uid FROM chats c WHERE temporary AND deleted_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND m.status = 'streaming')
           AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.chat_id = c.id AND v.status = 'making')"
    )
    .select_as()
    .await?;
    if over.is_empty() {
        return Ok(());
    }
    for (id, uid) in over {
        erase_chat(id).await?;
        notices::forget(&format!("/c/{uid}")).await?;
    }
    voice::forget_old().await?;

    Ok(())
}

/// Everything that was said, attached and made in the chat. The sums of the bill stay, and so does what the person keeps in
/// favorites, in a folder or in another chat or has given to others.
async fn erase_chat(chat_id: i64) -> laravel::Result<()> {
    db::query!(
        "UPDATE files SET chat_id = NULL WHERE chat_id = {chat_id} AND (starred
           OR EXISTS (SELECT 1 FROM folder_files k WHERE k.file_id = files.id)
           OR EXISTS (SELECT 1 FROM message_files o JOIN messages m ON m.id = o.message_id
             WHERE o.file_id = files.id AND m.chat_id <> {chat_id}))"
    )
    .update()
    .await?;
    db::query!("UPDATE artifacts SET chat_id = NULL WHERE chat_id = {chat_id} AND (starred OR access <> 'private')")
        .update()
        .await?;
    let files: Vec<String> = db::query!("SELECT uid FROM files WHERE chat_id = {chat_id}")
        .select_as()
        .await?;
    for uid in files {
        files::erase(&uid).await?;
    }

    db::transaction(async |_| {
        db::query!("DELETE FROM artifacts WHERE chat_id = {chat_id}")
            .delete()
            .await?;
        // The database gives the numbers of the newest rows out again, and a new answer must not meet an old bill.
        db::query!("UPDATE usage_calls SET chat_id = NULL, message_id = NULL WHERE chat_id = {chat_id}")
            .update()
            .await?;
        db::query!("DELETE FROM connection_calls WHERE chat_id = {chat_id}")
            .delete()
            .await?;
        db::query!("DELETE FROM chat_events WHERE chat_id = {chat_id}")
            .delete()
            .await?;
        db::query!("DELETE FROM messages WHERE chat_id = {chat_id}")
            .delete()
            .await?;
        db::query!("DELETE FROM chats WHERE id = {chat_id}").delete().await?;

        Ok(())
    })
    .await
}

const COPIES: usize = 7;

/// A daily copy of the database beside it. The last seven stay.
// shortcut: the copies live on the same disk, so they save from a mistake and not from a lost server; send them away when a place is given.
pub async fn copy_database() -> laravel::Result<()> {
    let file = db::query!("SELECT file FROM pragma_database_list WHERE name = 'main'")
        .scalar::<String>()
        .await?
        .unwrap_or_default();
    let Some(beside) = Path::new(&file).parent().filter(|_| !file.is_empty()) else {
        return Ok(());
    };

    copy_into(&beside.join("copies"), &laravel::now().date().to_string()).await
}

async fn copy_into(folder: &Path, day: &str) -> laravel::Result<()> {
    let ready = folder.join(format!("{day}.sqlite"));
    if tokio::fs::try_exists(&ready).await? {
        return Ok(());
    }
    tokio::fs::create_dir_all(folder).await?;
    let draft = folder.join("draft");
    if tokio::fs::try_exists(&draft).await? {
        tokio::fs::remove_file(&draft).await?;
    }
    let target = draft.to_string_lossy().into_owned();
    db::query!("VACUUM INTO {target}").statement().await?;
    tokio::fs::rename(&draft, &ready).await?;

    keep_last(folder).await
}

pub async fn keep_last(folder: &Path) -> laravel::Result<()> {
    let mut copies = Vec::new();
    let mut entries = tokio::fs::read_dir(folder).await?;
    while let Some(entry) = entries.next_entry().await? {
        copies.push(entry.path());
    }
    copies.sort_unstable();
    for old in copies.iter().rev().skip(COPIES) {
        tokio::fs::remove_file(old).await?;
    }

    Ok(())
}
