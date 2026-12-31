use laravel::db;
use laravel::prelude::*;
use serde::Serialize;

use crate::models::User;
use crate::support::clock::now_ms;
use crate::support::turn;

/// The words of one person that are not sent yet. The version tells whether another device has changed them.
#[derive(Debug, Default, Serialize, db::FromRow)]
pub struct Draft {
    pub content: String,
    pub version: i64,
}

#[derive(Clone, Copy)]
pub struct Place {
    chat_id: Option<i64>,
    folder_id: Option<i64>,
}

impl Place {
    /// A chat by its uid, or `new:` with the folder where a new chat will begin and zero without one. A chat in the
    /// trash keeps its draft, because it may come back. A temporary chat has none.
    pub async fn find(user: &User, name: &str) -> laravel::Result<Self> {
        let user_id = user.id;
        if let Some(folder) = name.strip_prefix("new:") {
            let folder_id: i64 = folder.parse().ok().or_abort(404)?;
            if folder_id != 0 {
                db::query!("SELECT id FROM folders WHERE id = {folder_id} AND user_id = {user_id}")
                    .scalar::<i64>()
                    .await?
                    .or_abort(404)?;
            }

            return Ok(Self {
                chat_id: None,
                folder_id: Some(folder_id).filter(|id| *id != 0),
            });
        }

        let chat_id = db::query!(
            "SELECT id FROM chats c WHERE uid = {name} AND NOT temporary AND (user_id = {user_id}
               OR EXISTS (SELECT 1 FROM chat_members g WHERE g.chat_id = c.id AND g.user_id = {user_id}))"
        )
        .scalar::<i64>()
        .await?
        .or_abort(404)?;

        Ok(Self {
            chat_id: Some(chat_id),
            folder_id: None,
        })
    }
}

/// Whether the question of this person that was sent from here has arrived.
pub async fn has_taken(user_id: i64, place: Place, client_id: &str) -> laravel::Result<bool> {
    let taken = match place.chat_id {
        Some(chat_id) => db::query!(
            "SELECT EXISTS (SELECT 1 FROM messages WHERE chat_id = {chat_id} AND client_id = {client_id} AND user_id = {user_id})
               OR EXISTS (SELECT 1 FROM queued_questions WHERE chat_id = {chat_id} AND client_id = {client_id} AND user_id = {user_id})"
        )
        .scalar::<bool>()
        .await?,
        None => {
            db::query!("SELECT EXISTS (SELECT 1 FROM chats WHERE user_id = {user_id} AND client_id = {client_id})")
                .scalar::<bool>()
                .await?
        }
    };

    Ok(taken == Some(true))
}

pub async fn read(user_id: i64, Place { chat_id, folder_id }: Place) -> laravel::Result<Draft> {
    let draft = db::query!(
        "SELECT content, version FROM drafts WHERE user_id = {user_id} AND chat_id IS NOT DISTINCT FROM {chat_id} AND folder_id IS NOT DISTINCT FROM {folder_id}"
    )
    .select_one_as()
    .await?;

    Ok(draft.unwrap_or_default())
}

/// Saves the words when nobody has changed them since `base`. The draft as it stands comes back either way, so other
/// words in the answer mean that another device was first and the two texts must be put together.
pub async fn write(user_id: i64, place: Place, content: &str, base: i64) -> laravel::Result<Draft> {
    let Place { chat_id, folder_id } = place;
    let content = &content.replace('\0', "");

    turn::write(async |_| {
        let known = read(user_id, place).await?;
        if known.content == *content || (known.version != 0 && known.version != base) {
            return Ok(known);
        }

        db::query!(
            "DELETE FROM drafts WHERE user_id = {user_id} AND chat_id IS NOT DISTINCT FROM {chat_id} AND folder_id IS NOT DISTINCT FROM {folder_id}"
        )
        .delete()
        .await?;
        if content.trim().is_empty() {
            return Ok(Draft::default());
        }
        let version = now_ms().max(known.version + 1);
        db::query!(
            "INSERT INTO drafts (user_id, chat_id, folder_id, content, version)
             VALUES ({user_id}, {chat_id}, {folder_id}, {content}, {version})"
        )
        .insert()
        .await?;

        Ok(Draft {
            content: content.to_owned(),
            version,
        })
    })
    .await
}

/// Moves the words begun in a folder out of it before the folder goes.
pub async fn leave_folder(user_id: i64, folder_id: i64) -> laravel::Result<()> {
    let (inside, outside) = (
        Place {
            chat_id: None,
            folder_id: Some(folder_id),
        },
        Place {
            chat_id: None,
            folder_id: None,
        },
    );
    let left = read(user_id, inside).await?.content;
    if left.is_empty() {
        return Ok(());
    }
    let known = read(user_id, outside).await?;
    let all = if known.content.is_empty() {
        left
    } else {
        format!("{}\n\n{left}", known.content)
    };
    write(user_id, outside, &all, known.version).await?;

    Ok(())
}
