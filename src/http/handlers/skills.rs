use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{db, task};
use serde_json::{Value, json};

use crate::actions::charges::Work;
use crate::actions::chats;
use crate::actions::skills::{self, Draft, Skill};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

#[laravel::input]
#[validate(authenticated)]
pub struct SkillForm {
    #[validate(required, max_length(80))]
    title: String,
    #[validate(max_length(200))]
    about: Option<String>,
    #[validate(required, max_length(20_000))]
    instructions: String,
    fields: Value,
    /// The chat a new skill is made from.
    chat: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Sharing {
    shared: bool,
}

#[laravel::query]
pub struct Source {
    /// The chat to make a skill from.
    chat: Option<String>,
}

impl SkillForm {
    fn draft(self) -> laravel::Result<Draft> {
        Ok(Draft {
            title: self.title,
            about: self.about.unwrap_or_default(),
            instructions: self.instructions,
            fields: serde_json::from_value(self.fields).ok().or_abort(422)?,
        })
    }
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;

    Ok(inertia::render(
        "Skills/Index",
        props! { items => skills::all(&user, &seat).await?, ready => skills::ready_made() },
    ))
}

/// For the list that opens on "/" in the message field.
pub async fn list(user: Authenticated<User>) -> laravel::Result<Json<Vec<Skill>>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(skills::all(&user, &seat).await?))
}

pub async fn create(user: Authenticated<User>, Query(source): Query<Source>) -> laravel::Result<Page> {
    let _ = Seat::of(&user).await?;

    Ok(inertia::render(
        "Skills/Edit",
        props! { item => None::<Skill>, versions => Vec::<skills::Version>::new(), chat_uid => source.chat, may_change => true },
    ))
}

pub async fn draft(
    Authenticated(user): Authenticated<User>,
    Params(uid): Params<String>,
) -> laravel::Result<Json<Draft>> {
    let seat = Seat::of(&user).await?;
    let chat_id = chats::find(&user, &seat, &uid).await?.id;
    // Paid work runs to its end even when the browser leaves.
    let draft = task::spawn(async move {
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: Some(chat_id),
            message_id: None,
            origin: "skill",
            kind: "text",
        };

        skills::from_chat(&work, chat_id).await
    })
    .await??;

    Ok(Json(draft))
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<SkillForm>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let mut strange_chat = None;
    if let Some(chat) = form.chat.clone() {
        let chat_id = chats::find(&user, &seat, &chat).await?.id;
        strange_chat = skills::is_strange(chat_id).await?.then_some(chat);
    }
    let uid = skills::create(&user, &seat, &form.draft()?, strange_chat.as_deref()).await?;

    Ok(Json(json!({ "uid": uid })))
}

pub async fn show(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let skill = skills::find(&user, &seat, &uid).await?;

    Ok(inertia::render(
        "Skills/Edit",
        props! {
            versions => skills::versions(skill.id).await?,
            may_change => skills::may_change(&skill, &seat).is_ok(),
            chat_uid => None::<String>,
            item => skill,
        },
    ))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<SkillForm>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let skill = skills::find(&user, &seat, &uid).await?;
    skills::may_change(&skill, &seat)?;
    skills::save(&user, &skill, &form.draft()?).await?;

    Ok(Json(json!({ "uid": uid })))
}

pub async fn share(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<Sharing>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let skill = skills::find(&user, &seat, &uid).await?;
    laravel::abort_unless(skill.mine, 403)?;
    let (id, shared) = (skill.id, form.shared);

    db::query!("UPDATE skills SET shared = {shared} WHERE id = {id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let skill = skills::find(&user, &seat, &uid).await?;
    skills::may_change(&skill, &seat)?;
    let (id, now) = (skill.id, now_ms());

    db::query!("UPDATE skills SET deleted_at = {now} WHERE id = {id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
