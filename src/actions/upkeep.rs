use laravel::db;

use crate::actions::{files, forks, notices, voice};
use crate::support::clock::{DAY_MS, now_ms};
use crate::support::turn;

const JOURNAL_MS: i64 = 10 * 60 * 1000;
const CUT_OFF_MS: i64 = 60 * 60 * 1000;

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
    let cut_off = now_ms() - CUT_OFF_MS;

    // Files of a shared chat whose copying was cut off belong to no chat and would only take the room of the person.
    let gone: Vec<String> = db::query!(
        "SELECT uid FROM files f WHERE deleted_at < {before} OR (taken AND deleted_at < {cut_off} AND chat_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM message_files t WHERE t.file_id = f.id))"
    )
    .select()
    .await?
    .iter()
    .map(|row| row.try_get("uid"))
    .collect::<Result<_, _>>()?;
    for uid in gone {
        files::erase(&uid).await?;
    }

    turn::write(async |_| {
        // What these chats made outlives them, and so does the border of their folder.
        db::query!(
            "UPDATE files SET apart = true WHERE chat_id IN (SELECT id FROM chats WHERE deleted_at < {before} AND (folder_id IS NOT NULL OR apart))"
        )
        .update()
        .await?;
        db::query!(
            "UPDATE artifacts SET apart = true WHERE chat_id IN (SELECT id FROM chats WHERE deleted_at < {before} AND (folder_id IS NOT NULL OR apart))"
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
               SELECT 1 FROM chats c WHERE c.workspace_id = skills.workspace_id AND c.strange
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
    turn::write(async |_| {
        db::query!(
            "UPDATE chats SET deleted_at = {now} WHERE temporary AND deleted_at IS NULL AND updated_at < {before}
               AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = chats.id AND m.status = 'streaming')"
        )
        .update()
        .await
    })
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
    turn::write(async |_| {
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
            .await
    })
    .await?;
    let files: Vec<String> = db::query!("SELECT uid FROM files WHERE chat_id = {chat_id}")
        .select_as()
        .await?;
    for uid in files {
        files::erase(&uid).await?;
    }

    turn::write(async |_| {
        db::query!("DELETE FROM artifacts WHERE chat_id = {chat_id}")
            .delete()
            .await?;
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
