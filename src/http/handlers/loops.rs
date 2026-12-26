use laravel::ai::Schema;
use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::cadence::Cadence;
use crate::actions::charges::Work;
use crate::actions::loops::{self, Loop, Plan};
use crate::actions::{chats, skills, small};
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;

const RUNS: i64 = 14;

#[derive(Serialize, db::FromRow)]
struct Listed {
    uid: String,
    title: String,
    prompt: String,
    #[db(json)]
    cadence: Cadence,
    timezone: String,
    state: String,
    next_at: Option<i64>,
    #[db(json)]
    runs: Vec<String>,
    month_cost_nano: i64,
}

#[derive(Serialize, db::FromRow)]
struct Ran {
    id: i64,
    status: String,
    reason: Option<String>,
    rehearsal: bool,
    created_at: i64,
    message_id: Option<i64>,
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
    #[validate(between(1_000_000, 100_000_000_000))]
    run_limit_nano: i64,
    #[validate(between(1_000_000, 1_000_000_000_000))]
    month_limit_nano: i64,
    on: bool,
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

#[laravel::query]
pub struct Opened {
    run: Option<i64>,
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
    fn plan(self) -> laravel::Result<Plan> {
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
            run_limit_nano: self.run_limit_nano,
            month_limit_nano: self.month_limit_nano,
            on: self.on,
        })
    }
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let (user_id, workspace_id, start) = (user.id, seat.workspace_id, crate::actions::budgets::month_start_ms());

    let items: Vec<Listed> = db::query!(
        "SELECT l.uid, l.title, l.prompt, l.cadence, l.timezone, l.state, l.next_at,
           (SELECT json_group_array(status) FROM (SELECT status FROM (SELECT id, status FROM loop_runs r
              WHERE r.loop_id = l.id AND r.rehearsal = 0 ORDER BY id DESC LIMIT {RUNS}) ORDER BY id)) AS runs,
           (SELECT coalesce(sum(c.cost_nano), 0) FROM usage_calls c WHERE c.chat_id = l.chat_id AND c.created_at >= {start}
              AND c.status = 'settled') AS month_cost_nano
         FROM loops l WHERE l.user_id = {user_id} AND l.workspace_id = {workspace_id} AND l.deleted_at IS NULL
         ORDER BY l.state = 'stopped' DESC, l.created_at DESC"
    )
    .select_as()
    .await?;

    Ok(inertia::render("Loops/Index", props! { items }))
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
            item => None::<Loop>, models => AiModel::for_chat().await?, text => query.text,
            skill => skill.map(|skill| json!({ "title": skill.title, "instructions": skill.instructions })),
        },
    ))
}

const UNDERSTAND: &str = "The person describes a task that must repeat by itself. Split it into the task for one run and the \
     schedule. Keep every condition and limit they gave. Do not add steps they did not ask for. If they gave no time, take \
     09:00. If they gave no rhythm, take every day. Write the title and the task in the person's language.";

pub async fn understand(user: Authenticated<User>, Valid(wish): Valid<Wish>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let work = Work {
        user: &user,
        seat: &seat,
        chat_id: None,
        message_id: None,
        origin: "loop",
        kind: "text",
    };
    let understood: Understood = small::ask(&work, UNDERSTAND, &wish.text).await?;

    Ok(Json(serde_json::to_value(understood)?))
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<LoopForm>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let uid = loops::create(&user, &seat, form.plan()?).await?;

    Ok(Json(json!({ "uid": uid })))
}

pub async fn show(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(opened): Query<Opened>,
) -> laravel::Result<Page> {
    let item = loops::find(&user, &uid).await?;
    let (id, chat_id) = (item.id, item.chat_id);

    let runs: Vec<Ran> = db::query!(
        "SELECT id, status, reason, rehearsal, created_at, message_id FROM loop_runs WHERE loop_id = {id} ORDER BY id DESC LIMIT 60"
    )
    .select_as()
    .await?;
    let run_id = opened.run.or(runs.first().map(|run| run.id));
    let message_id = runs
        .iter()
        .find(|run| Some(run.id) == run_id)
        .and_then(|run| run.message_id);
    let message = match message_id {
        Some(id) => Some(chats::message(chat_id, id).await?),
        None => None,
    };

    Ok(inertia::render(
        "Loops/Show",
        props! {
            month_cost_nano => loops::month_cost(chat_id).await?,
            item, runs, run_id, message,
        },
    ))
}

pub async fn edit(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let item = loops::find(&user, &uid).await?;

    Ok(inertia::render(
        "Loops/Edit",
        props! { item, models => AiModel::for_chat().await?, text => None::<String>, skill => None::<Value> },
    ))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<LoopForm>,
) -> laravel::Result<Json<Value>> {
    let item = loops::find(&user, &uid).await?;
    loops::change(&item, form.plan()?).await?;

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
    let loop_id = item.id;
    let busy = db::query!("SELECT id FROM loop_runs WHERE loop_id = {loop_id} AND status = 'running'")
        .scalar::<i64>()
        .await?;
    if busy.is_some() {
        laravel::abort!(409, "{}", laravel::lang::get!("It is already running."));
    }

    Ok(Json(json!({ "run": loops::run_now(&item, form.rehearsal).await? })))
}

pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let item = loops::find(&user, &uid).await?;
    loops::turn(&item, false).await?;
    let (id, now) = (item.id, now_ms());

    db::query!("UPDATE loops SET deleted_at = {now} WHERE id = {id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}
