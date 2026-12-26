use std::path::Path;

use laravel::db;

use crate::actions::files;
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
        db::query!("DELETE FROM skills WHERE deleted_at < {before}")
            .delete()
            .await?;
        db::query!("DELETE FROM chats WHERE deleted_at < {before}")
            .delete()
            .await?;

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
