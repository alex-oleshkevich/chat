use std::time::Duration;

use laravel::auth::Auth;
use laravel::container::Inject;
use laravel::db;
use laravel::http::sse::{self, EventStream};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::str;
use serde_json::json;
use tokio::time::{Instant, timeout_at};

use crate::actions::answers::{self, Terms};
use crate::actions::chats::{self, Depth, Shelf};
use crate::actions::queue;
use crate::actions::researches::{self, Wish};
use crate::actions::skills::{Draft, Skill};
use crate::actions::{accounts, choices, comparisons, files, forks, notices, plans, skills};
use crate::config::company::Company;
use crate::config::paddle::Paddle;
use crate::models::{AiModel, Job, Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::{Live, TYPING};
use crate::support::turn;

const SKILLS_AT_HAND: usize = 4;

#[laravel::query]
pub struct NewChatPage {
    folder: Option<i64>,
    /// A file from the library to ask about.
    file: Option<String>,
    /// A skill to start with.
    skill: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewChat {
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
    #[serde(default)]
    aloud: bool,
    connections: Option<Vec<String>>,
    folder_id: Option<i64>,
    model_id: Option<i64>,
    #[serde(default)]
    depth: Depth,
    /// What was chosen in the window before a research.
    research: Option<Wish>,
    /// The models that answer together. Empty when there is one answer.
    #[validate(max_items(3))]
    #[serde(default)]
    compare: Vec<i64>,
    /// Keep the chat out of every list and forget it in a day.
    #[serde(default)]
    temporary: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ChatPatch {
    #[validate(max_length(120))]
    title: Option<String>,
    pinned: Option<bool>,
    archived: Option<bool>,
    /// Zero takes the chat out of its folder.
    folder_id: Option<i64>,
    /// False makes an ordinary chat of a temporary one.
    temporary: Option<bool>,
    model_id: Option<i64>,
    /// The connections switched on here.
    #[validate(max_items(50))]
    connections: Option<Vec<String>>,
    /// The models that answer together here. An empty list switches the comparison off.
    #[validate(max_items(3))]
    compare: Option<Vec<i64>>,
}

#[laravel::query]
pub struct ShowPage {
    /// Open the chat scrolled to this message.
    at: Option<i64>,
    /// Open the list of people at once.
    #[default]
    share: bool,
}

#[laravel::query]
pub struct After {
    #[serde(default)]
    after: i64,
    /// How the page calls itself when it tells that the person looked away.
    tab: Option<String>,
}

#[laravel::auth::page(home)]
pub async fn create(auth: Auth<User>, Query(query): Query<NewChatPage>) -> laravel::Result<Page> {
    let Some(user) = auth.user().await? else {
        let models: Vec<String> = AiModel::for_chat(None)
            .await?
            .into_iter()
            .map(|model| model.name)
            .collect();
        let plans = if Paddle::current().takes_payments() {
            plans::cards().await?
        } else {
            Vec::new()
        };

        return Ok(inertia::render(
            "Landing",
            props! {
                models,
                plans,
                signup_open => accounts::signup_open().await?,
                has_rules => Company::current().is_known(),
            },
        ));
    };
    let seat = Seat::of(&user).await?;
    if let Some(folder_id) = query.folder {
        chats::check_folder(&user, &seat, folder_id).await?;
    }

    let files = match &query.file {
        Some(uid) => vec![files::find(&user, uid).await?.card()],
        None => Vec::new(),
    };
    let known = skills::all(&user, &seat).await?;
    let skill = match &query.skill {
        Some(uid) => Some(known.iter().find(|skill| skill.uid == *uid).or_abort(404)?.clone()),
        None => None,
    };
    let own: Vec<Skill> = known.into_iter().take(SKILLS_AT_HAND).collect();
    let ready: Vec<Draft> = skills::ready_made()
        .into_iter()
        .filter(|draft| own.iter().all(|skill| skill.title != draft.title))
        .take(SKILLS_AT_HAND - own.len())
        .collect();

    Ok(inertia::render(
        "Chat/New",
        props! {
            models => AiModel::for_chat(Some(user.id)).await?,
            answer_percent => comparisons::share(&plans::standing(user.id).await?).await?,
            folder_id => query.folder,
            files,
            skill,
            own,
            ready,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<NewChat>,
) -> laravel::Result<Json<serde_json::Value>> {
    let seat = Seat::of(&user).await?;

    let uid = answers::launch(async move {
        turn::write(async |_| {
            let NewChat { free, client_id, content, files, skill, web, aloud, connections, folder_id, model_id, depth, research, compare, temporary } = &form;
            let connections = connections.as_ref().map(serde_json::to_string).transpose()?;
            laravel::abort_if(content.trim().is_empty() && files.is_empty(), 422)?;
            let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());

            let known = db::query!("SELECT uid FROM chats WHERE user_id = {user_id} AND client_id = {client_id}")
                .scalar::<String>()
                .await?;
            if let Some(uid) = known {
                return Ok((uid, Vec::new()));
            }
            let folder_id = folder_id.filter(|_| !temporary);
            if let Some(folder_id) = folder_id {
                chats::check_folder(&user, &seat, folder_id).await?;
            }

            let model = match model_id {
                Some(id) => AiModel::pick(Some(*id)).await?,
                None => choices::model(user.id, Job::Chat).await?,
            };
            let (uid, title) = (str::ulid().to_string().to_lowercase(), chats::title_from(content));
            let web = web.unwrap_or(true);
            let chat_id = db::query!(
                "INSERT INTO chats (uid, workspace_id, user_id, client_id, folder_id, title, model_id, web, connections, named, temporary,
                   created_at, updated_at)
                 VALUES ({uid}, {workspace_id}, {user_id}, {client_id}, {folder_id}, {title}, {model.id}, {web}, {connections}, {temporary}, {temporary},
                   {now}, {now})
                 RETURNING id"
            )
            .insert_returning_id()
            .await?
            .or_abort(500)?;
            let question_id = chats::ask(user.id, chat_id, None, client_id, content).await?;
            comparisons::remember(chat_id, compare).await?;
            let compare = comparisons::together(&user, compare, *free).await?;
            if compare.is_empty() {
                chats::deepen(question_id, *depth).await?;
            }
            chats::attach(&user, chat_id, question_id, files).await?;
            if let Some(skill) = skill {
                skills::attach(question_id, &skills::find(&user, &seat, skill).await?).await?;
            }
            if !compare.is_empty() {
                let runs = comparisons::begin(&user, &seat, chat_id, question_id, compare, web).await?;

                return Ok((uid, runs));
            }
            let research = researches::Asked {
                wish: research.clone().unwrap_or_default(),
                client_id: Some(client_id.clone()),
                continues: None,
            };
            let terms = Terms { aloud: *aloud, free: *free, research, ..Terms::chat(web) };
            let run = answers::begin(&user, &seat, chat_id, question_id, model, terms).await?;

            Ok((uid, vec![run]))
        })
        .await
    })
    .await?;

    Ok(Json(json!({ "uid": uid })))
}

pub async fn show(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(query): Query<ShowPage>,
) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let at = match query.at {
        Some(message_id) => Some(comparisons::seen_at(message_id).await?),
        None => None,
    };
    if let Some(message_id) = at {
        let chat = chats::find(&user, &seat, &uid).await?;
        if chat.role != "reader"
            && !chats::is_open(&chat, message_id).await?
            && chats::active_answers(chat.id).await?.is_empty()
        {
            chats::open_version(chat.id, message_id).await?;
        }
    }
    let (chat, page) = db::transaction(async |_| {
        let chat = chats::find(&user, &seat, &uid).await?;
        let page = chats::page(&chat, None, at).await?;

        Ok((chat, page))
    })
    .await?;

    Ok(inertia::render(
        "Chat/Show",
        props! {
            chat => card(&chat, &user).await?,
            origin => forks::origin(&chat, &user).await?,
            forks => forks::of_chat(&chat, &user).await?,
            page,
            at => query.at,
            share => query.share,
            models => AiModel::for_chat(Some(user.id)).await?,
            answer_percent => comparisons::share(&plans::standing(user.id).await?).await?,
        },
    ))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(patch): Valid<ChatPatch>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    let (chat_id, now) = (chat.id, now_ms());

    turn::write(async |_| {
        if let Some(title) = patch.title.as_deref().map(str::trim).filter(|title| !title.is_empty()) {
            db::query!("UPDATE chats SET title = {title}, named = true WHERE id = {chat_id}")
                .update()
                .await?;
        }
        if let Some(pinned) = patch.pinned {
            db::query!("UPDATE chats SET pinned_at = CASE WHEN {pinned} THEN {now} END WHERE id = {chat_id}")
                .update()
                .await?;
        }
        if let Some(archived) = patch.archived {
            db::query!("UPDATE chats SET archived_at = CASE WHEN {archived} THEN {now} END WHERE id = {chat_id}")
                .update()
                .await?;
        }
        if let Some(folder_id) = patch.folder_id {
            if folder_id != 0 {
                chats::check_folder(&user, &seat, folder_id).await?;
            }
            chats::move_to(&user, &seat, &chat, (folder_id != 0).then_some(folder_id)).await?;
        }
        if patch.temporary == Some(false) {
            db::query!("UPDATE chats SET temporary = false, named = false WHERE id = {chat_id} AND temporary")
                .update()
                .await?;
        }
        if let Some(connections) = &patch.connections {
            let connections = serde_json::to_string(connections)?;
            db::query!("UPDATE chats SET connections = {connections} WHERE id = {chat_id}")
                .update()
                .await?;
        }
        if let Some(compare) = &patch.compare {
            comparisons::remember(chat_id, compare).await?;
        }
        if let Some(model_id) = patch.model_id {
            AiModel::pick(Some(model_id)).await?;
            db::query!("UPDATE chats SET model_id = {model_id} WHERE id = {chat_id}")
                .update()
                .await?;
        }

        Ok(())
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    live: Inject<Live>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let (chat_id, now) = (chats::own(&user, &seat, &uid).await?.id, now_ms());

    for answer_id in chats::active_answers(chat_id).await? {
        live.stop(answer_id);
    }
    db::query!("UPDATE chats SET deleted_at = {now} WHERE id = {chat_id}")
        .update()
        .await?;
    db::query!("DELETE FROM chat_links WHERE chat_id = {chat_id}")
        .delete()
        .await?;
    notices::forget(&format!("/c/{uid}")).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn restore(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    let restored = db::query!(
        "UPDATE chats SET deleted_at = NULL
         WHERE uid = {uid} AND user_id = {user_id} AND workspace_id = {workspace_id} AND NOT temporary"
    )
    .update()
    .await?;
    laravel::abort_if(restored == 0, 404)?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn archive(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;

    Ok(inertia::render(
        "Chat/Archive",
        props! {
            archived => chats::list(&user, &seat, Shelf::Archived).await?,
            trashed => chats::list(&user, &seat, Shelf::Trashed).await?,
        },
    ))
}

// Sends everything after the cursor, then waits for the journal to grow. `reset` means the cursor is already pruned.
pub async fn events(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(query): Query<After>,
    live: Inject<Live>,
    request: Request,
) -> laravel::Result<EventStream> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let resumed = request
        .headers()
        .get("last-event-id")
        .and_then(|id| id.to_str().ok()?.parse().ok());
    let mut cursor: i64 = resumed.unwrap_or(query.after);
    let chat_id = chat.id;
    let mut changes = live.subscribe(chat_id);
    let (user_id, guest) = (user.id, chat.role != "owner");
    let presence = live.enter(chat_id, user_id, &user.name, query.tab.filter(|tab| tab.len() <= 64));
    let line_changed = serde_json::to_string(&chats::ChatEvent::Queue)?;

    // The browser reconnects by itself, and each new connection checks the session and access again.
    let until = Instant::now() + Duration::from_secs(300);

    Ok(EventStream::channel(async move |sender| {
        let mut company = String::new();
        let mut line = String::new();
        let mut new_line = true;
        loop {
            if Instant::now() >= until {
                return Ok(());
            }
            changes.borrow_and_update();
            // Access may be taken away, and the number of an erased chat is given to a new one. Its uid never is.
            match chats::find(&user, &seat, &uid).await {
                Ok(chat) if chat.id == chat_id => {}
                Err(error) if error.status() != StatusCode::NOT_FOUND => return Err(error),
                _ => {
                    sender.send(sse::Event::new("gone", "")).await?;
                    return Ok(());
                }
            }
            let here = presence.company();
            let now_here = serde_json::to_string(&here)?;
            if now_here != company {
                sender.send(sse::Event::new("people", now_here.clone())).await?;
                company = now_here;
            }
            let newest = db::query!("SELECT seq FROM chats WHERE id = {chat_id}").scalar::<i64>().await?.unwrap_or(0);
            let events: Vec<(i64, String)> =
                db::query!("SELECT seq, payload FROM chat_events WHERE chat_id = {chat_id} AND seq > {cursor} ORDER BY seq LIMIT 500")
                    .select()
                    .await?
                    .iter()
                    .map(|row| Ok((row.try_get("seq")?, row.try_get("payload")?)))
                    .collect::<laravel::Result<_>>()?;
            let next = events.first().map_or(newest + 1, |(seq, _)| *seq);
            if next != cursor + 1 {
                sender.send(sse::Event::new("reset", "").id(newest.to_string())).await?;
                cursor = newest;
                continue;
            }

            let full = events.len() == 500;
            for (seq, payload) in events {
                if payload == line_changed {
                    new_line = true;
                } else {
                    let payload = if guest { chats::event_without_finds(payload) } else { payload };
                    sender.send(sse::Event::new("chat", payload).id(seq.to_string())).await?;
                }
                cursor = seq;
            }
            if std::mem::take(&mut new_line) {
                let now = serde_json::to_string(&queue::line(chat_id, &user, &seat).await?)?;
                if now != line {
                    sender.send(sse::Event::new("queue", now.clone())).await?;
                    line = now;
                }
            }

            if full {
                continue;
            }
            let pause = if here.iter().any(|person| person.typing) {
                until.min(Instant::now() + TYPING)
            } else {
                until
            };
            if let Ok(Err(_)) = timeout_at(pause, changes.changed()).await {
                return Ok(());
            }
        }
    })
    .without_end_event())
}

#[laravel::query]
pub struct Older {
    folder: Option<i64>,
    before: i64,
}

pub async fn older(
    user: Authenticated<User>,
    Query(wanted): Query<Older>,
) -> laravel::Result<Json<Vec<chats::ChatItem>>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(chats::older(&user, &seat, wanted.folder, wanted.before).await?))
}

pub async fn card(chat: &chats::Chat, user: &User) -> laravel::Result<serde_json::Value> {
    let (chat_id, user_id, now) = (chat.id, user.id, now_ms());
    let task = db::query!(
        "SELECT l.uid FROM loop_runs r JOIN loops l ON l.id = r.loop_id
         WHERE r.chat_id = {chat_id} AND l.user_id = {user_id} AND l.deleted_at IS NULL"
    )
    .scalar::<String>()
    .await?;
    let public = db::query!(
        "SELECT EXISTS (SELECT 1 FROM chat_links WHERE chat_id = {chat_id} AND live AND expires_at > {now})"
    )
    .scalar::<bool>()
    .await?;
    let compare: Vec<i64> = match &chat.compare {
        Some(models) if chat.role == "owner" => serde_json::from_str(models)?,
        _ => Vec::new(),
    };

    Ok(json!({
        "public": public, "compare": compare, "temporary": chat.temporary, "task": task,
        "uid": chat.uid, "title": chat.title, "folder_id": chat.folder_id, "model_id": chat.model_id, "web": chat.web,
        "role": chat.role, "room": chats::is_room(chat.id).await?, "me": user.id,
        "others_wrote": chats::has_several_authors(chat.id).await?,
        "connections": chat.connections.as_deref().and_then(|list| serde_json::from_str::<Vec<String>>(list).ok()),
    }))
}

pub async fn sidebar(user: &User, seat: &Seat) -> laravel::Result<serde_json::Value> {
    Ok(json!({
        "chats": chats::list(user, seat, Shelf::Open).await?,
        "folders": chats::folders(user, seat).await?,
        "news": notices::news(user.id).await?,
    }))
}
