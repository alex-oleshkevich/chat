use laravel::prelude::*;
use laravel::validation::InvalidInput;
use laravel::{db, lang};

use crate::actions::chats;
use crate::actions::drafts;
use crate::actions::files::{self, FileCard, StoredFile};
use crate::actions::folders::{self, FolderMemory};
use crate::http::handlers;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

#[laravel::input]
#[validate(authenticated)]
pub struct FolderForm {
    #[validate(required, max_length(80))]
    name: String,
    #[validate(max_length(20_000))]
    instructions: Option<String>,
    /// The chat this folder is made for.
    chat: Option<String>,
    #[validate(max_length(20_000))]
    memory: Option<String>,
    sees_common: Option<bool>,
    /// Of the memory the person has edited. Without it the memory stays as it is.
    memory_at: Option<i64>,
}

pub async fn make(user: &User, form: &FolderForm) -> laravel::Result<i64> {
    let seat = Seat::of(user).await?;
    let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());
    let (name, instructions) = (&form.name, form.instructions.as_deref().unwrap_or_default());
    let chat = match &form.chat {
        Some(uid) => Some(chats::own(user, &seat, uid).await?),
        None => None,
    };

    turn::write(async |_| {
        let id = db::query!(
            "INSERT INTO folders (workspace_id, user_id, name, instructions, created_at)
             VALUES ({workspace_id}, {user_id}, {name}, {instructions}, {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;
        if let Some(chat) = &chat {
            chats::move_to(user, &seat, chat, Some(id)).await?;
        }

        Ok(id)
    })
    .await
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<FolderForm>) -> laravel::Result<Redirect> {
    let id = make(&user, &form).await?;
    if form.chat.is_some() {
        return Ok(Redirect::back());
    }

    Ok(Redirect::to(format!(
        "{}?folder={id}",
        route!(handlers::chats::create)?
    )))
}

pub async fn update(
    user: Authenticated<User>,
    Params(id): Params<i64>,
    Valid(form): Valid<FolderForm>,
) -> laravel::Result<Redirect> {
    let seat = Seat::of(&user).await?;
    chats::check_folder(&user, &seat, id).await?;

    let (name, instructions) = (&form.name, form.instructions.unwrap_or_default());
    let memory = form.memory_at.map(|updated_at| FolderMemory {
        text: form.memory.unwrap_or_default(),
        sees_common: form.sees_common.unwrap_or(true),
        updated_at,
    });
    turn::write(async |_| {
        if let Some(memory) = &memory
            && !memory.save(id).await?
        {
            return Err(refusal(
                "memory",
                lang::get!("The memory has changed in a chat. Copy your text, open the folder again and paste it."),
            ));
        }
        db::query!("UPDATE folders SET name = {name}, instructions = {instructions} WHERE id = {id}")
            .update()
            .await?;

        Ok(())
    })
    .await?;

    Ok(Redirect::back())
}

fn refusal(field: &str, words: impl ToString) -> laravel::Error {
    let mut errors = InvalidInput::new();
    errors.add(field, words.to_string());

    errors.into()
}

pub async fn memory(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Json<FolderMemory>> {
    chats::check_folder(&user, &Seat::of(&user).await?, id).await?;

    Ok(Json(FolderMemory::of(id).await?))
}

pub async fn destroy(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let seat = Seat::of(&user).await?;
    chats::check_folder(&user, &seat, id).await?;

    if folders::is_answering(id).await? {
        return Err(refusal("folder", lang::get!("Wait for the answer or stop it.")));
    }
    turn::write(async |_| {
        drafts::leave_folder(user.id, id).await?;

        folders::delete(id).await
    })
    .await?;

    Ok(redirect!(handlers::chats::create))
}

pub async fn files(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Json<Vec<FileCard>>> {
    chats::check_folder(&user, &Seat::of(&user).await?, id).await?;

    // Only what the person may still open: they could have left the team or the chat the file is from.
    let user_id = user.id;
    let known: Vec<StoredFile> = db::query!(
        "SELECT f.id, f.uid, f.name, f.mime, f.kind, f.bytes, f.width, f.height, f.origin, NULL AS text, f.note
         FROM folder_files k JOIN files f ON f.id = k.file_id
         WHERE k.folder_id = {id} AND f.deleted_at IS NULL AND ((f.user_id = {user_id} AND EXISTS (SELECT 1 FROM members s
             WHERE s.workspace_id = f.workspace_id AND s.user_id = {user_id} AND s.disabled_at IS NULL)) OR EXISTS (
           SELECT 1 FROM message_files mf JOIN messages m ON m.id = mf.message_id
             JOIN chat_access a ON a.chat_id = m.chat_id WHERE mf.file_id = f.id AND a.user_id = {user_id}))
         ORDER BY f.name"
    )
    .select_as()
    .await?;

    Ok(Json(known.iter().map(StoredFile::card).collect()))
}

pub async fn add_file(
    user: Authenticated<User>,
    Params((id, uid)): Params<(i64, String)>,
) -> laravel::Result<StatusCode> {
    chats::check_folder(&user, &Seat::of(&user).await?, id).await?;
    let file = files::find(&user, &uid).await?;
    if file.text.is_none() {
        laravel::abort!(422, "{}", lang::get!("This file has no text to answer from."));
    }

    db::query!("INSERT INTO folder_files (folder_id, file_id) VALUES ({id}, {file.id}) ON CONFLICT DO NOTHING")
        .insert()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_file(
    user: Authenticated<User>,
    Params((id, uid)): Params<(i64, String)>,
) -> laravel::Result<StatusCode> {
    chats::check_folder(&user, &Seat::of(&user).await?, id).await?;
    folders::take_out(id, &uid).await?;

    Ok(StatusCode::NO_CONTENT)
}
