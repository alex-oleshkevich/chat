use laravel::prelude::*;
use laravel::{db, str};

use crate::actions::{chats, plans};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const PORTION_BYTES: usize = 500_000;

#[laravel::input]
pub struct OldMessage {
    asked: bool,
    #[validate(required, max_length(400_000))]
    text: String,
    at: i64,
}

#[laravel::input]
pub struct OldChat {
    /// The id it had there, so a second import does not repeat it.
    #[validate(required, max_length(100))]
    id: String,
    /// A chat without a name arrives as nothing.
    #[validate(max_length(300))]
    #[serde(default)]
    title: Option<String>,
    #[validate(required, max_items(5000))]
    messages: Vec<OldMessage>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Import {
    #[validate(one_of(["ChatGPT", "Claude"]))]
    from: String,
    #[validate(required, max_items(200))]
    chats: Vec<OldChat>,
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<Import>) -> laravel::Result<Json<serde_json::Value>> {
    let seat = Seat::of(&user).await?;
    let mut added = 0;

    let folder_id = folder(&user, &seat, &form.from).await?;
    for chat in &form.chats {
        added += i64::from(bring(&user, &seat, folder_id, &form.from, chat).await?);
    }

    Ok(Json(serde_json::json!({ "added": added })))
}

async fn folder(user: &User, seat: &Seat, name: &str) -> laravel::Result<i64> {
    let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());
    let found = db::query!(
        "SELECT id FROM folders WHERE user_id = {user_id} AND workspace_id = {workspace_id} AND name = {name} LIMIT 1"
    )
    .scalar::<i64>()
    .await?;
    if let Some(id) = found {
        return Ok(id);
    }

    db::query!(
        "INSERT INTO folders (workspace_id, user_id, name, created_at)
         VALUES ({workspace_id}, {user_id}, {name}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)
}

async fn bring(user: &User, seat: &Seat, folder_id: i64, from: &str, chat: &OldChat) -> laravel::Result<bool> {
    let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());
    let uid = str::ulid().to_string().to_lowercase();
    let client_id = format!("import:{from}:{}", chat.id);
    let title: String = match chat.title.as_deref().unwrap_or_default().replace('\0', "").trim() {
        "" => from.to_owned(),
        title => title.chars().take(120).collect(),
    };
    let past = |at: i64| at.clamp(0, now);
    let bytes = i64::try_from(chat.messages.iter().map(|message| message.text.len()).sum::<usize>())?;
    let begun = past(chat.messages.first().map_or(now, |message| message.at));
    let ended = past(chat.messages.last().map_or(now, |message| message.at));

    // It lies in the bin until all its messages are in. One left there halfway is begun anew.
    if let Some(half) = db::query!(
        "SELECT id FROM chats WHERE user_id = {user_id} AND client_id = {client_id} AND head_id IS NULL AND deleted_at IS NOT NULL"
    )
    .scalar::<i64>()
    .await?
    {
        db::query!("DELETE FROM messages WHERE chat_id = {half}").delete().await?;
        db::query!("DELETE FROM chats WHERE id = {half}").delete().await?;
    }
    let chat_id = turn::write(async |_| {
        let id = db::query!(
            "INSERT INTO chats (uid, workspace_id, user_id, client_id, folder_id, title, imported_bytes, created_at, updated_at, deleted_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {client_id}, {folder_id}, {title}, {bytes}, {begun}, {ended}, {now})
             ON CONFLICT (user_id, client_id) DO NOTHING RETURNING id"
        )
        .insert_returning_id()
        .await?;
        if id.is_some() {
            plans::check_space(user_id, 0).await?;
        }

        Ok(id)
    })
    .await?;
    let Some(chat_id) = chat_id else {
        return Ok(false);
    };

    let mut parent: Option<i64> = None;
    for portion in portions(&chat.messages) {
        parent = db::transaction(async |_| {
            let mut parent = parent;
            for message in portion {
                let (at, text) = (past(message.at), message.text.replace('\0', ""));
                let (role, author, model) = if message.asked {
                    ("user", Some(user_id), None)
                } else {
                    ("assistant", None, Some(from))
                };
                let id = db::query!(
                    "INSERT INTO messages (chat_id, user_id, parent_id, role, content, status, model_name, created_at, finished_at)
                     VALUES ({chat_id}, {author}, {parent}, {role}, {text}, 'done', {model}, {at}, {at}) RETURNING id"
                )
                .insert_returning_id()
                .await?
                .or_abort(500)?;
                chats::index(id).await?;
                parent = Some(id);
            }

            Ok(parent)
        })
        .await?;
    }
    db::query!("UPDATE chats SET head_id = {parent}, deleted_at = NULL WHERE id = {chat_id}")
        .update()
        .await?;

    Ok(true)
}

/// A long chat goes in by portions, so answers being written get their turn at the database.
fn portions(messages: &[OldMessage]) -> Vec<&[OldMessage]> {
    let (mut portions, mut start, mut bytes) = (Vec::new(), 0, 0);
    for (place, message) in messages.iter().enumerate() {
        bytes += message.text.len();
        if bytes >= PORTION_BYTES || place + 1 == messages.len() {
            portions.push(&messages[start..=place]);
            (start, bytes) = (place + 1, 0);
        }
    }

    portions
}
