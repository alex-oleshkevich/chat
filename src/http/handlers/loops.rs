use laravel::ai::Schema;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{db, task};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::cadence::Cadence;
use crate::actions::charges::Work;
use crate::actions::chats::MessageCard;
use crate::actions::loops::{self, Loop, Plan};
use crate::actions::{chats, notices, skills, small};
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;

const RUNS: i64 = 14;
const HISTORY: i64 = 60;
const GIST_FROM: i64 = 2_000;

#[derive(Serialize, db::FromRow)]
pub struct Listed {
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
    /// How the last run ended, a trial too.
    last: Option<String>,
    /// The first words of the last result.
    gist: Option<String>,
}

#[derive(Serialize, db::FromRow)]
struct Ran {
    id: i64,
    status: String,
    reason: Option<String>,
    rehearsal: bool,
    created_at: i64,
    message_id: Option<i64>,
    gist: String,
}

/// The result on the page.
#[derive(Serialize)]
struct Shown {
    run: i64,
    message: Option<MessageCard>,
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

    let mut items: Vec<Listed> = db::query!(
        "SELECT l.uid, l.title, l.prompt, l.cadence, l.timezone, l.state, l.next_at,
           (SELECT json_group_array(status) FROM (SELECT status FROM (SELECT id, status FROM loop_runs r
              WHERE r.loop_id = l.id AND r.rehearsal = 0 ORDER BY id DESC LIMIT {RUNS}) ORDER BY id)) AS runs,
           (SELECT status FROM loop_runs r WHERE r.loop_id = l.id ORDER BY id DESC LIMIT 1) AS last,
           (SELECT substr(m.content, 1, {GIST_FROM}) FROM loop_runs r JOIN messages m ON m.id = r.message_id
              WHERE r.loop_id = l.id AND r.status = 'done' ORDER BY r.id DESC LIMIT 1) AS gist
         FROM loops l WHERE l.user_id = {user_id} AND l.workspace_id = {workspace_id} AND l.deleted_at IS NULL
         ORDER BY l.state = 'stopped' DESC, l.created_at DESC"
    )
    .select_as()
    .await?;
    for item in &mut items {
        item.gist = item.gist.as_deref().map(loops::gist);
    }

    Ok(items)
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
            item => None::<Loop>, models => AiModel::for_chat(Some(user.id)).await?, text => query.text,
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

pub async fn show(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(opened): Query<Opened>,
) -> laravel::Result<Page> {
    let item = loops::find(&user, &uid).await?;
    let (id, chat_id, chosen) = (item.id, item.chat_id, opened.run);

    let mut runs: Vec<Ran> = db::query!(
        "SELECT r.id, r.status, r.reason, r.rehearsal, r.created_at, r.message_id,
           coalesce(substr(m.content, 1, {GIST_FROM}), '') AS gist
         FROM loop_runs r LEFT JOIN messages m ON m.id = r.message_id WHERE r.loop_id = {id} AND (r.id = {chosen}
           OR r.id IN (SELECT id FROM loop_runs WHERE loop_id = {id} ORDER BY id DESC LIMIT {HISTORY})
           OR r.id = (SELECT id FROM loop_runs WHERE loop_id = {id} AND status = 'done' ORDER BY id DESC LIMIT 1))
         ORDER BY r.id DESC"
    )
    .select_as()
    .await?;
    for run in &mut runs {
        run.gist = loops::gist(&run.gist);
    }

    let latest = runs.first();
    let last_result = runs.iter().find(|run| run.status == "done");
    // What happens now and the last result are the page itself; any other run is a look into the past.
    let past = runs.iter().find(|run| {
        Some(run.id) == chosen
            && [latest, last_result]
                .into_iter()
                .flatten()
                .all(|known| known.id != run.id)
    });
    let message = async |run: &Ran| match run.message_id {
        Some(id) => chats::message(chat_id, id).await.map(Some),
        None => Ok(None),
    };
    let shown = match past.or(last_result) {
        Some(run) => Some(Shown {
            run: run.id,
            message: message(run).await?,
        }),
        None => None,
    };
    let work = match latest.filter(|run| run.status == "running") {
        Some(run) => message(run).await?,
        None => None,
    };
    let is_past = past.is_some();
    let folder = db::query!("SELECT f.name FROM chats c JOIN folders f ON f.id = c.folder_id WHERE c.id = {chat_id}")
        .scalar::<String>()
        .await?;

    Ok(inertia::render(
        "Loops/Show",
        props! {
            item, runs, shown, work, is_past, folder,
        },
    ))
}

pub async fn edit(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Page> {
    let item = loops::find(&user, &uid).await?;

    Ok(inertia::render(
        "Loops/Edit",
        props! { item, models => AiModel::for_chat(Some(user.id)).await?, text => None::<String>, skill => None::<Value> },
    ))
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

    Ok(Json(json!({ "run": loops::run_now(&item, form.rehearsal).await? })))
}

pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let item = loops::find(&user, &uid).await?;
    loops::turn(&item, false).await?;
    let (id, chat_id, now) = (item.id, item.chat_id, now_ms());

    db::query!("UPDATE loops SET deleted_at = {now} WHERE id = {id}")
        .update()
        .await?;
    db::query!("UPDATE chats SET deleted_at = {now} WHERE id = {chat_id}")
        .update()
        .await?;
    notices::forget(&format!("/loops/{uid}")).await?;

    Ok(StatusCode::NO_CONTENT)
}
