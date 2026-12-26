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
        db::query!("DELETE FROM chats WHERE deleted_at < {before}")
            .delete()
            .await?;

        Ok(())
    })
    .await
}
