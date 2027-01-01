use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;

use crate::actions::answers::{self, Terms};
use crate::actions::artifacts::Pointed;
use crate::actions::chats::{self, Depth};
use crate::actions::queue::{self, Queued};
use crate::actions::researches::{self, Wish};
use crate::actions::{comparisons, forks, skills};
use crate::models::{AiModel, Seat, User};
use crate::support::turn;

#[laravel::query]
pub struct Older {
    before: Option<i64>,
    /// Everything back to this message at once.
    until: Option<i64>,
}

#[laravel::input]
#[derive(Serialize)]
#[validate(authenticated)]
pub struct NewMessage {
    /// The person knows that a free model answers because their plan is used up.
    #[serde(default)]
    free: bool,
    #[validate(required, min_length(8), max_length(64))]
    client_id: String,
    #[validate(max_length(400_000))]
    #[serde(default)]
    content: String,
    #[validate(max_items(20))]
    #[serde(default)]
    files: Vec<String>,
    skill: Option<String>,
    web: Option<bool>,
    model_id: Option<i64>,
    #[serde(default)]
    depth: Depth,
    /// What was chosen in the window before a research.
    research: Option<Wish>,
    /// The models that answer together. Empty when there is one answer.
    #[validate(max_items(3))]
    #[serde(default)]
    compare: Vec<i64>,
    /// The person speaks and listens instead of typing and reading.
    #[serde(default)]
    aloud: bool,
    /// False when the message is only for the people in the chat.
    calls_ai: Option<bool>,
    /// Answers given in a form, as pairs of question and answer.
    form: Option<serde_json::Value>,
    /// What the person has open beside the chat.
    pointed: Option<Pointed>,
    /// The edited message: the new text becomes another version next to it.
    replaces: Option<i64>,
}

impl NewMessage {
    /// The message as it waits in the line. An edited message cannot wait: what it replaces may change meanwhile.
    pub async fn waiting(mut self, user: &User, seat: &Seat) -> laravel::Result<serde_json::Value> {
        laravel::abort_if(self.replaces.is_some(), 422)?;
        // Its price was agreed for the chat as it is now.
        if self.depth == Depth::Research {
            laravel::abort!(409, "{}", lang::get!("Wait until the answer in this chat is ready."));
        }
        if let Some(pointed) = self.pointed {
            self.pointed = Some(pointed.checked(user, seat).await?);
        }

        Ok(serde_json::to_value(self)?)
    }
}

pub async fn index(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(query): Query<Older>,
) -> laravel::Result<Json<chats::Page>> {
    let seat = Seat::of(&user).await?;

    let page = db::transaction(async |_| {
        let chat = chats::find(&user, &seat, &uid).await?;

        chats::page(&user, &chat, query.before, query.until).await
    })
    .await?;

    Ok(Json(page))
}

pub async fn source(
    user: Authenticated<User>,
    Params((uid, id, number)): Params<(String, i64, i64)>,
) -> laravel::Result<Json<serde_json::Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let chat_id = chat.id;

    let row = db::query!(
        "SELECT s.url, s.title, s.text, s.read_at FROM sources s JOIN messages m ON m.id = s.message_id
         WHERE m.id = {id} AND m.chat_id = {chat_id} AND s.number = {number}"
    )
    .select_one()
    .await?
    .or_abort(404)?;
    let (url, title, text, read_at): (String, String, String, i64) = (
        row.try_get("url")?,
        row.try_get("title")?,
        row.try_get("text")?,
        row.try_get("read_at")?,
    );
    laravel::abort_if(chat.role != "owner" && chats::is_find(&url), 404)?;

    Ok(Json(
        serde_json::json!({ "url": url, "title": title, "text": text, "read_at": read_at }),
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<NewMessage>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;

    ask(user, seat, uid, form, None).await
}

pub async fn ask(
    user: User,
    seat: Seat,
    uid: String,
    form: NewMessage,
    queued: Option<Queued>,
) -> laravel::Result<StatusCode> {
    answers::launch(async move {
        turn::write(async |_| {
            let chat = chats::to_write(&user, &seat, &uid).await?;
            let NewMessage {
                free,
                client_id,
                content,
                files,
                skill,
                web,
                model_id,
                replaces,
                calls_ai,
                form,
                pointed,
                aloud,
                depth,
                research,
                compare,
            } = &form;
            let calls_ai = calls_ai.unwrap_or(true) || !chats::is_room(chat.id).await?;
            let chat_id = chat.id;
            if let Some(queued) = queued
                && !queue::take(chat_id, queued.id).await?
            {
                return Ok((StatusCode::NO_CONTENT, Vec::new()));
            }
            laravel::abort_if(content.trim().is_empty() && files.is_empty(), 422)?;

            let known = db::query!("SELECT id FROM messages WHERE chat_id = {chat_id} AND client_id = {client_id}")
                .scalar::<i64>()
                .await?;
            if known.is_some() {
                return Ok((StatusCode::NO_CONTENT, Vec::new()));
            }

            if calls_ai {
                chats::ensure_idle(chat_id).await?;
            }
            let parent = match replaces {
                Some(old) => {
                    let old = chats::message(chat_id, *old).await?;
                    laravel::abort_unless(
                        old.role == "user" && old.user_id.is_none_or(|author| author == user.id),
                        403,
                    )?;
                    old.parent_id
                }
                None => chat.head_id,
            };
            let model = AiModel::pick(model_id.or(chat.model_id)).await?;
            let question_id = chats::ask(user.id, chat_id, parent, client_id, content).await?;
            forks::name_by(chat_id, question_id, content).await?;
            let compare = comparisons::together(&user, compare, *free).await?;
            if compare.is_empty() {
                chats::deepen(question_id, *depth).await?;
            }
            if let Some(form) = form {
                let form = form.to_string();
                laravel::abort_if(form.len() > 40_000, 422)?;
                db::query!("UPDATE messages SET form = {form} WHERE id = {question_id}")
                    .update()
                    .await?;
            }
            if let Some(pointed) = pointed {
                let pointed = serde_json::to_string(&pointed.clone().checked(&user, &seat).await?)?;
                db::query!("UPDATE messages SET pointed = {pointed} WHERE id = {question_id}")
                    .update()
                    .await?;
            } else if let Some(old) = replaces {
                db::query!("UPDATE messages SET pointed = (SELECT pointed FROM messages WHERE id = {old}) WHERE id = {question_id}")
                    .update()
                    .await?;
            }
            chats::attach(&user, chat_id, question_id, files).await?;
            let web = web.unwrap_or(chat.web);
            db::query!("UPDATE chats SET web = {web} WHERE id = {chat_id}")
                .update()
                .await?;
            if let Some(skill) = skill {
                skills::attach(question_id, &skills::find(&user, &seat, skill).await?).await?;
            } else if let Some(old) = replaces {
                db::query!(
                    "INSERT INTO message_skills (message_id, skill_id, number)
                     SELECT {question_id}, skill_id, number FROM message_skills WHERE message_id = {old}"
                )
                .insert()
                .await?;
            }
            if !calls_ai {
                chats::set_head(chat_id, question_id).await?;

                return Ok((StatusCode::NO_CONTENT, Vec::new()));
            }
            let seat = chats::payer(&user, &chat).await?;
            let asked_at = queued.map(|queued| queued.asked_at);
            if !compare.is_empty() {
                let runs = comparisons::begin(&user, &seat, chat_id, question_id, compare, web).await?;

                return Ok((
                    StatusCode::NO_CONTENT,
                    runs.into_iter().map(|run| run.asked_at(asked_at)).collect(),
                ));
            }
            let terms = Terms {
                aloud: *aloud,
                research: researches::Asked {
                    wish: research.clone().unwrap_or_default(),
                    client_id: Some(client_id.clone()),
                    continues: None,
                },
                free: *free,
                ..Terms::chat(web)
            };
            let run = answers::begin(&user, &seat, chat_id, question_id, model, terms).await?;

            Ok((StatusCode::NO_CONTENT, vec![run.asked_at(asked_at)]))
        })
        .await
    })
    .await
}

pub async fn open(user: Authenticated<User>, Params((uid, id)): Params<(String, i64)>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::to_write(&user, &seat, &uid).await?;

    chats::open_version(chat.id, comparisons::seen_at(id).await?).await?;

    Ok(StatusCode::NO_CONTENT)
}
