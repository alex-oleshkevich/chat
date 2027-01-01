use std::cmp::Reverse;
use std::time::Duration;

use laravel::http::client;
use laravel::{db, lang};
use serde_json::{Value, json};

use crate::actions::budgets;
use crate::actions::charges::{self, Hold};
use crate::actions::chats;
use crate::actions::choices;
use crate::actions::files::{self, Origin, StoredFile};
use crate::actions::loops;
use crate::actions::media::{self, nano};
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::own_keys;
use crate::actions::plans;
use crate::actions::tools::Desk;
use crate::models::{AiModel, Job, ProviderKind, Seat, User};
use crate::support::clock::now_ms;

pub const SHAPES: [&str; 3] = ["16:9", "9:16", "1:1"];
/// The shortest video of a model that does not name its lengths.
const SHORTEST: u32 = 4;
const LONGEST_WAIT_MS: i64 = 60 * 60 * 1000;
/// A ready video must fit, because by then it is paid.
const ROOM_BYTES: i64 = 30 * 1024 * 1024;
const GUESSED_SECOND_NANO: i64 = 400_000_000;

pub struct Scene<'a> {
    pub prompt: &'a str,
    pub seconds: u32,
    pub shape: Option<&'a str>,
    /// The picture the video starts with.
    pub first: Option<StoredFile>,
}

/// Only the reseller has the request for videos that is used here.
pub async fn model(user_id: i64, name: Option<&str>) -> laravel::Result<Option<AiModel>> {
    let model = match name {
        Some(name) => Some(choices::named(Job::Video, name).await?),
        None => choices::model(user_id, Job::Video).await.ok(),
    };

    Ok(model.filter(|model| matches!(model.kind, ProviderKind::Openrouter | ProviderKind::Compatible)))
}

/// The length nearest to the wanted one that the model can make, the longer of two equally near.
pub fn length(model: &AiModel, wanted: u32) -> u32 {
    lengths(model)
        .into_iter()
        .min_by_key(|seconds| (seconds.abs_diff(wanted), Reverse(*seconds)))
        .unwrap_or(wanted)
}

fn lengths(model: &AiModel) -> Vec<u32> {
    model
        .lengths
        .as_deref()
        .and_then(|list| serde_json::from_str(list).ok())
        .unwrap_or_default()
}

/// The longest video this money is enough for, when the wanted one costs more.
fn shorter(model: &AiModel, wanted: u32, nano: i64) -> Option<u32> {
    let mut can = lengths(model);
    if can.is_empty() {
        can = (SHORTEST..wanted).collect();
    }

    can.into_iter()
        .filter(|&seconds| seconds < wanted && price(model, seconds) <= nano)
        .max()
}

pub fn price(model: &AiModel, seconds: u32) -> i64 {
    model
        .unit_nano
        .unwrap_or(GUESSED_SECOND_NANO)
        .saturating_mul(i64::from(seconds))
}

/// How many percent of the plan this video takes. On an own key it takes nothing.
pub async fn share(user_id: i64, model: &AiModel, seconds: u32) -> laravel::Result<i64> {
    let model = own_keys::prefer(user_id, model.clone()).await?;
    if model.on_own_key {
        return Ok(0);
    }
    let charged = price(&model, seconds).saturating_mul(charges::markup("video", &model).await?) / 1000;

    Ok(plans::percent(charged, plans::standing(user_id).await?.inside_nano))
}

/// Refuses a video there is no money for before the person is asked for a yes to it.
pub async fn check_room(desk: &Desk, model: &AiModel, seconds: u32) -> laravel::Result<()> {
    let work = desk.work("video");
    let model = own_keys::prefer(desk.user.id, model.clone()).await?;
    let price = price(&model, seconds);
    let room = budgets::room(&desk.user, &model, charges::markup(work.kind, &model).await?).await?;
    if room.status == 402
        && room.nano < price
        && let Some(shorter) = shorter(&model, seconds, room.nano)
    {
        let refusal = lang::get!(
            "What is left of your limit is enough for a video of :seconds seconds.",
            seconds = shorter
        );
        loops::keep_reason(desk.answer_id, &refusal).await?;
        laravel::abort!(402, "{refusal}");
    }

    charges::check(&work, &model, price).await
}

/// Orders a video. It is ready in minutes, so the answer does not wait and `collect` brings it into the chat.
pub async fn order(desk: &Desk, model: AiModel, scene: Scene<'_>) -> laravel::Result<()> {
    plans::check_space(desk.user.id, ROOM_BYTES).await?;
    let work = desk.work("video");
    let model = own_keys::prefer(desk.user.id, model).await?;
    let price = price(&model, scene.seconds);

    let hold = charges::hold(&work, &model, price).await?;
    let call_id = hold.id();
    let remote_id = match ask(&model, &scene).await {
        Ok(id) => id,
        Err(error) => {
            hold.failed("error", "video", media::cost_of(&error)).await?;
            return Err(error);
        }
    };

    let (user_id, workspace_id, now) = (desk.user.id, desk.seat.workspace_id, now_ms());
    db::query!(
        "INSERT INTO videos (user_id, workspace_id, chat_id, message_id, model_id, call_id, hold_nano, remote_id, seconds,
           prompt, status, created_at)
         VALUES ({user_id}, {workspace_id}, {desk.chat_id}, {desk.answer_id}, {model.id}, {call_id}, {price}, {remote_id},
           {scene.seconds}, {scene.prompt}, 'making', {now})"
    )
    .insert()
    .await?;

    Ok(())
}

/// Orders a video at the provider. Gives the name of the order there.
pub async fn ask(model: &AiModel, scene: &Scene<'_>) -> laravel::Result<String> {
    let mut body =
        json!({ "model": model.slug, "prompt": scene.prompt, "duration": scene.seconds, "resolution": "720p" });
    if let Some(shape) = scene.shape.filter(|shape| SHAPES.contains(shape)) {
        body["aspect_ratio"] = json!(shape);
    }
    if let Some(first) = &scene.first {
        body["frame_images"] = json!([{
            "type": "image_url", "image_url": { "url": media::data_url(first).await? }, "frame_type": "first_frame",
        }]);
    }
    let job = media::call(model, "/videos", &body, Duration::from_secs(60)).await?;

    job["id"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| laravel::abort_with(422, lang::get!("The model returned nothing.")))
}

#[derive(db::FromRow)]
struct Ordered {
    id: i64,
    user_id: i64,
    workspace_id: i64,
    chat_id: i64,
    chat_uid: String,
    message_id: i64,
    model_id: Option<i64>,
    call_id: i64,
    hold_nano: i64,
    remote_id: String,
    seconds: i64,
    prompt: String,
    created_at: i64,
}

pub enum Fate {
    Ready { bytes: Vec<u8>, cost: Option<i64> },
    Failed { reason: String, cost: Option<i64> },
    Waiting,
}

/// Asks about the ordered videos and puts the ready ones into their answers.
pub async fn collect() -> laravel::Result<()> {
    let ordered: Vec<Ordered> = db::query!(
        "SELECT v.id, v.user_id, v.workspace_id, v.chat_id, c.uid AS chat_uid, v.message_id, v.model_id, v.call_id,
           v.hold_nano, v.remote_id, v.seconds, v.prompt, v.created_at
         FROM videos v JOIN chats c ON c.id = v.chat_id WHERE v.status = 'making' ORDER BY v.id"
    )
    .select_as()
    .await?;

    for video in ordered {
        let late = now_ms() - video.created_at > LONGEST_WAIT_MS;
        let (fate, model) = check(&video).await.unwrap_or_else(|error| {
            tracing::warn!(%error, video = video.id, "a video was not checked");
            (Fate::Waiting, String::new())
        });
        match fate {
            Fate::Waiting if !late => {}
            Fate::Waiting => close(&video, "failed").await?,
            Fate::Failed { cost, .. } => {
                Hold::resume(video.call_id, video.hold_nano)
                    .failed("error", "video", cost)
                    .await?;
                close(&video, "failed").await?;
            }
            Fate::Ready { bytes, cost } => {
                // One video that cannot be kept must not hold up the others.
                if let Err(error) = keep(&video, bytes, cost, model).await {
                    tracing::warn!(%error, video = video.id, "a ready video was not kept");
                    if late || error.status().is_client_error() {
                        close(&video, "failed").await?;
                    }
                }
            }
        }
    }

    Ok(())
}

/// What became of the video, with the name of its model.
async fn check(video: &Ordered) -> laravel::Result<(Fate, String)> {
    let model_id = video.model_id;
    let model: Option<AiModel> = db::query!("SELECT * FROM available_models WHERE id = {model_id}")
        .select_one_as()
        .await?;
    let Some(model) = model else {
        let reason = "no model".to_owned();

        return Ok((Fate::Failed { reason, cost: None }, String::new()));
    };
    let call_id = video.call_id;
    let own = db::query!("SELECT funding = 'own_key' FROM usage_calls WHERE id = {call_id}")
        .scalar::<bool>()
        .await?
        .unwrap_or(false);
    // The person may have added a key since, and only the one that ordered the video can see it.
    let model = if own {
        own_keys::on_key(video.user_id, model).await?
    } else {
        model
    };

    Ok((look(&model, &video.remote_id).await?, model.name))
}

pub async fn look(model: &AiModel, remote_id: &str) -> laravel::Result<Fate> {
    let key = model.key()?.unwrap_or_default();
    let address = format!("{}/videos/{remote_id}", model.base_url);

    let job: Value = client::get(&address)
        .token(&key)
        .total_timeout(Duration::from_secs(30))
        .await?
        .ensure_successful()?
        .json()?;
    let cost = nano(&job["usage"]);
    match job["status"].as_str().unwrap_or_default() {
        "completed" => {}
        "failed" | "cancelled" | "expired" => {
            tracing::warn!(remote_id, reason = %job["error"], "a video was not made");
            let error = &job["error"];
            let reason = error["message"]
                .as_str()
                .or(error.as_str())
                .unwrap_or("failed")
                .to_owned();
            return Ok(Fate::Failed { reason, cost });
        }
        _ => return Ok(Fate::Waiting),
    }
    // The address is built here and not taken from the answer, so the key never goes to another server.
    let request = client::get(format!("{address}/content"))
        .token(&key)
        .query([("index", "0")])
        .timeout(Duration::from_secs(300));
    let film = media::answered(model, request)
        .await
        .map_err(|error| media::refused(model, 502, &json!(media::reason_of(&error)), cost))?;

    Ok(Fate::Ready {
        bytes: film.bytes().to_vec(),
        cost,
    })
}

async fn keep(video: &Ordered, bytes: Vec<u8>, cost: Option<i64>, model: String) -> laravel::Result<()> {
    Hold::resume(video.call_id, video.hold_nano)
        .paid("video", video.seconds, cost)
        .await?;
    let user_id = video.user_id;
    let user: Option<User> = db::query!("SELECT * FROM users WHERE id = {user_id}")
        .select_one_as()
        .await?;
    let Some(user) = user else {
        return close(video, "failed").await;
    };
    let seat = Seat::in_workspace(&user, video.workspace_id).await?;

    let short: String = video.prompt.chars().take(60).collect();
    let name = format!("{}.mp4", short.replace(['/', '\\', '\n'], " ").trim());
    let origin = Origin {
        chat_id: Some(video.chat_id),
        prompt: Some(video.prompt.clone()),
        model_name: Some(model),
        paid: true,
        ..Default::default()
    };
    match files::store(&user, &seat, &name, Some("video/mp4"), bytes, origin).await {
        Ok(file) => {
            files::attach(video.message_id, file.id).await?;
            // The chats that were started meanwhile hold the same promise.
            let message_id = video.message_id;
            let copies: Vec<(i64, i64)> =
                db::query!("SELECT chat_id, id FROM messages WHERE copied_from = {message_id}")
                    .select_as()
                    .await?;
            for (chat_id, copy) in copies {
                files::attach(copy, file.id).await?;
                chats::publish_message(chat_id, copy).await?;
            }
        }
        Err(error) => {
            tracing::warn!(%error, video = video.id, "a ready video was not saved");
            return close(video, "failed").await;
        }
    }

    close(video, "done").await
}

async fn close(video: &Ordered, status: &str) -> laravel::Result<()> {
    let id = video.id;
    db::query!("UPDATE videos SET status = {status} WHERE id = {id}")
        .update()
        .await?;
    let title = if status == "done" {
        lang::get!("Your video is ready")
    } else {
        // A video that was made is already paid, and then this changes nothing.
        Hold::resume(video.call_id, video.hold_nano).free("error").await?;
        lang::get!("The video did not work out")
    };
    chats::publish_message(video.chat_id, video.message_id).await?;

    notices::tell(Notice {
        workspace_id: video.workspace_id,
        user_id: video.user_id,
        kind: Kind::Loop,
        title: &title,
        body: &video.prompt,
        link: &format!("/c/{}?at={}", video.chat_uid, video.message_id),
        reference: Some(format!("video:{id}")),
        needs: false,
    })
    .await
}
