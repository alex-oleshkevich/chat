use laravel::ai::Schema;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{db, task};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::cadence::Cadence;
use crate::actions::charges::Work;
use crate::actions::loops::{self, Loop, Plan};
use crate::actions::{notices, skills, small};
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;

const HISTORY: i64 = 60;
const GIST_FROM: i64 = 2_000;

#[derive(Serialize, db::FromRow)]
pub struct Listed {
    uid: String,
    title: String,
    #[db(json)]
    cadence: Cadence,
    state: String,
}

#[derive(Serialize, db::FromRow)]
struct Ran {
    id: i64,
    status: String,
    reason: Option<String>,
    created_at: i64,
    /// The first words of the result.
    gist: String,
    /// The chat with the result, unless the person deleted it.
    chat: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct LoopForm {
    #[validate(required, max_length(120))]
    title: String,
    #[validate(required, max_length(20_000))]
    prompt: String,
    model_id: Option<i64>,
    web: bool,
    cadence: Value,
    #[validate(required, max_length(64))]
    timezone: String,
    only_changes: bool,
    on: bool,
    /// The skill a new task is made from.
    skill: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Wish {
    #[validate(required, max_length(4000))]
    text: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Switch {
    on: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RunForm {
    rehearsal: bool,
}

#[laravel::query]
pub struct NewLoop {
    /// What to repeat, in words.
    text: Option<String>,
    skill: Option<String>,
}

/// A repeated task understood from the person's words.
#[derive(Clone, Debug, Serialize, Deserialize, Schema)]
struct Understood {
    /// Two to four words.
    title: String,
    /// The task for one run, complete and without the schedule.
    prompt: String,
    cadence: Cadence,
    /// True when the person wants to hear only about something new or changed.
    only_changes: bool,
}

impl LoopForm {
    fn plan(self, strange: bool) -> laravel::Result<Plan> {
        let cadence: Cadence = serde_json::from_value(self.cadence)
            .ok()
            .filter(Cadence::is_valid)
            .ok_or_else(|| laravel::abort_with(422, laravel::lang::get!("Check the schedule.")))?;

        Ok(Plan {
            title: self.title,
            prompt: self.prompt,
            model_id: self.model_id,
            web: self.web,
            cadence,
            timezone: self.timezone,
            only_changes: self.only_changes,
            on: self.on,
            strange,
            from_chat: None,
        })
    }
}

pub async fn items(user: &User) -> laravel::Result<Vec<Listed>> {
    let seat = Seat::of(user).await?;
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT uid, title, cadence, state FROM loops
         WHERE user_id = {user_id} AND workspace_id = {workspace_id} AND deleted_at IS NULL
         ORDER BY state = 'stopped' DESC, created_at DESC"
    )
    .select_as()
    .await
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    Ok(inertia::render("Loops/Index", props! { items => items(&user).await? }))
}

pub async fn create(user: Authenticated<User>, Query(query): Query<NewLoop>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let skill = match &query.skill {
        Some(uid) => Some(skills::find(&user, &seat, uid).await?),
        None => None,
    };

    Ok(inertia::render(
        "Loops/Edit",
        props! {
            item => None::<Loop>, runs => Vec::<Ran>::new(), models => AiModel::for_chat(Some(user.id)).await?, text => query.text,
            skill => skill.map(|skill| json!({ "uid": skill.uid, "title": skill.title, "instructions": skill.instructions })),
        },
    ))
}

const UNDERSTAND: &str = "The person describes a task that must repeat by itself. Split it into the task for one run and the \
     schedule. Keep every condition and limit they gave. Do not add steps they did not ask for. If they gave no time, take \
     09:00. If they gave no rhythm, take every day. Write the title and the task in the person's language.";

pub async fn understand(
    Authenticated(user): Authenticated<User>,
    Valid(wish): Valid<Wish>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    // Paid work runs to its end even when the browser leaves.
    let understood = task::spawn(async move {
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: None,
            message_id: None,
            origin: "loop",
            kind: "text",
        };

        small::ask::<Understood>(&work, UNDERSTAND, &wish.text).await
    })
    .await??;

    Ok(Json(serde_json::to_value(understood)?))
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<LoopForm>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let strange = match &form.skill {
        Some(uid) => skills::find(&user, &seat, uid).await?.taken,
        None => false,
    };
    let uid = loops::create(&user, &seat, form.plan(strange)?).await?;

    Ok(Json(json!({ "uid": uid })))
}

pub async fn show(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let item = loops::find(&user, &uid).await?;
    let id = item.id;
    let mut runs: Vec<Ran> = db::query!(
        "SELECT r.id, r.status, r.reason, r.created_at, coalesce(substr(m.content, 1, {GIST_FROM}), '') AS gist, c.uid AS chat
         FROM loop_runs r LEFT JOIN messages m ON m.id = r.message_id
           LEFT JOIN chats c ON c.id = r.chat_id AND c.kind = 'chat' AND c.deleted_at IS NULL
         WHERE r.loop_id = {id} ORDER BY r.id DESC LIMIT {HISTORY}"
    )
    .select_as()
    .await?;
    for run in &mut runs {
        run.gist = loops::gist(&run.gist);
    }

    Ok(inertia::render(
        "Loops/Edit",
        props! {
            item, runs, models => AiModel::for_chat(Some(user.id)).await?, text => None::<String>, skill => None::<Value>,
        },
    ))
}

/// Chats written before the task had one page lead here.
pub async fn edit(Params(uid): Params<String>) -> laravel::Result<Redirect> {
    Ok(redirect!(show, &uid))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<LoopForm>,
) -> laravel::Result<Json<Value>> {
    let item = loops::find(&user, &uid).await?;
    loops::change(&item, form.plan(false)?).await?;

    Ok(Json(json!({ "uid": uid })))
}

pub async fn turn(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(switch): Valid<Switch>,
) -> laravel::Result<StatusCode> {
    loops::turn(&loops::find(&user, &uid).await?, switch.on).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn run(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<RunForm>,
) -> laravel::Result<Json<Value>> {
    let item = loops::find(&user, &uid).await?;

    Ok(Json(json!({ "chat": loops::run_now(&item, form.rehearsal).await? })))
}

pub async fn destroy(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    live: Inject<Live>,
) -> laravel::Result<StatusCode> {
    let item = loops::find(&user, &uid).await?;
    loops::turn(&item, false).await?;
    let (id, chat_id, now) = (item.id, item.chat_id, now_ms());

    db::query!("UPDATE loops SET deleted_at = {now} WHERE id = {id}")
        .update()
        .await?;
    db::query!("UPDATE chats SET deleted_at = {now} WHERE id = {chat_id}")
        .update()
        .await?;
    let working = db::query!(
        "SELECT r.message_id FROM loop_runs r JOIN chats c ON c.id = r.chat_id
         WHERE r.loop_id = {id} AND r.status = 'running' AND c.kind = 'loop' AND r.message_id IS NOT NULL"
    )
    .scalar::<i64>()
    .await?;
    if let Some(answer_id) = working {
        live.stop(answer_id);
    }
    notices::forget(&format!("/loops/{uid}")).await?;

    Ok(StatusCode::NO_CONTENT)
}
