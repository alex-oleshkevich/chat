use laravel::container::Inject;
use laravel::prelude::*;
use laravel::task;

use crate::actions::researches::{self, Draft, Offers, Outline};
use crate::actions::{chats, choices};
use crate::models::{AiModel, Job, Seat, User};
use crate::support::live::Live;

#[laravel::query]
pub struct Planned {
    /// The chat of the question, unless it begins a new one.
    chat: Option<String>,
    /// The length of the question.
    #[serde(default)]
    letters: usize,
    /// The attached files, with commas between them.
    files: Option<String>,
    /// The model of the chat, which writes the report.
    model_id: Option<i64>,
    /// The model that searches.
    researcher_id: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Question {
    chat: Option<String>,
    #[validate(required, max_length(400_000))]
    content: String,
    #[serde(default)]
    temporary: bool,
}

pub async fn show(user: Authenticated<User>, Query(query): Query<Planned>) -> laravel::Result<Json<Offers>> {
    let seat = Seat::of(&user).await?;
    let chat = match &query.chat {
        Some(uid) => Some(chats::to_write(&user, &seat, uid).await?),
        None => None,
    };
    let write = match query.model_id.or(chat.as_ref().and_then(|chat| chat.model_id)) {
        Some(id) => AiModel::pick(Some(id)).await?,
        None => choices::model(user.id, Job::Chat).await?,
    };
    let files: Vec<String> = query
        .files
        .iter()
        .flat_map(|files| files.split(','))
        .filter(|uid| !uid.is_empty())
        .take(20)
        .map(ToOwned::to_owned)
        .collect();
    let draft = Draft {
        chat: chat.as_ref(),
        letters: query.letters,
        files: &files,
        write,
        model_id: query.researcher_id,
    };

    Ok(Json(researches::offers(&user, &draft).await?))
}

/// Splits a question into parts before the research starts.
pub async fn store(user: Authenticated<User>, Valid(form): Valid<Question>) -> laravel::Result<Json<Outline>> {
    let seat = Seat::of(&user).await?;
    let chat = match &form.chat {
        Some(uid) => Some(chats::to_write(&user, &seat, uid).await?),
        None => None,
    };
    let seat = match &chat {
        Some(chat) => chats::payer(&user, chat).await?,
        None => seat,
    };

    // Paid work runs to its end even when the browser leaves.
    let outline =
        task::spawn(
            async move { researches::outline(&user, &seat, chat.as_ref(), form.temporary, &form.content).await },
        )
        .await??;

    Ok(Json(outline))
}

/// Ends the search and asks for the report now.
pub async fn update(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    live: Inject<Live>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;
    let answer = chats::message(chat.id, id).await?;
    live.write_up(answer.id);

    Ok(StatusCode::NO_CONTENT)
}
