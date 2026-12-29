use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;

use crate::actions::plans;
use crate::models::{AiModel, Job, RESEARCH_CONTEXT, User};

/// Work for which people may choose a model of their own.
pub const JOBS: [Job; 6] = [
    Job::Image,
    Job::ImageEdit,
    Job::Video,
    Job::Music,
    Job::Speech,
    Job::Research,
];

/// The seconds of video whose price people see before they choose.
const SCENE_SECONDS: i64 = 5;

#[derive(Serialize)]
pub struct Choice {
    role: Job,
    /// What works while the person chose nothing. Without it the work is not set up at all.
    auto: String,
    chosen: Option<i64>,
    offers: Vec<Offer>,
}

#[derive(Serialize, db::FromRow)]
pub struct Offer {
    id: i64,
    name: String,
    maker: String,
    featured: bool,
    /// The part of the plan one picture, scene, song or page read aloud takes.
    percent: Option<f64>,
}

pub async fn all(user: &User) -> laravel::Result<Vec<Choice>> {
    let inside = plans::standing(user.id).await?.inside_nano;
    let mut choices = Vec::new();
    for role in JOBS {
        let Ok(auto) = AiModel::for_job(role).await else {
            continue;
        };
        choices.push(Choice {
            role,
            auto: auto.name,
            chosen: chosen(user.id, role).await?.map(|model| model.id),
            offers: offers(role, inside).await?,
        });
    }

    Ok(choices)
}

pub async fn offers(job: Job, inside: i64) -> laravel::Result<Vec<Offer>> {
    let (purpose, edits, research) = (job.purpose(), job == Job::ImageEdit, job == Job::Research);
    let units = if job == Job::Video { SCENE_SECONDS } else { 1 };

    db::query!(
        "WITH fit AS (SELECT * FROM available_models WHERE purpose = {purpose} AND problem IS NULL AND (sees_images OR NOT {edits})
             AND (NOT {research} OR (uses_tools AND coalesce(context_tokens, {RESEARCH_CONTEXT}) >= {RESEARCH_CONTEXT} AND slug NOT LIKE '%:free')))
         SELECT f.id, f.name, f.featured,
           CASE f.kind WHEN 'openrouter' THEN substr(f.slug, 1, max(instr(f.slug, '/') - 1, 0)) ELSE '' END AS maker,
           CASE WHEN {inside} > 0 THEN 0.1 * f.unit_nano * {units} * k.permille / {inside} END AS percent
         FROM fit f LEFT JOIN markups k ON k.kind = f.purpose
         WHERE f.featured OR f.name NOT IN (SELECT name FROM fit WHERE featured)
         ORDER BY f.featured DESC, f.name"
    )
    .select_as()
    .await
}

async fn chosen(user_id: i64, job: Job) -> laravel::Result<Option<AiModel>> {
    db::query!(
        "SELECT m.* FROM model_choices c JOIN available_models m ON m.id = c.model_id
         WHERE c.user_id = {user_id} AND c.role = {job} AND m.problem IS NULL"
    )
    .select_one_as()
    .await
}

/// The model this person chose, or the one of the operator while they chose nothing or their model is gone.
pub async fn model(user_id: i64, job: Job) -> laravel::Result<AiModel> {
    match chosen(user_id, job).await? {
        Some(model) => Ok(model),
        None => AiModel::for_job(job).await,
    }
}

pub async fn choose(user_id: i64, job: Job, model_id: Option<i64>) -> laravel::Result<()> {
    laravel::abort_unless(job == Job::Chat || JOBS.contains(&job), 404)?;
    let Some(model_id) = model_id else {
        db::query!("DELETE FROM model_choices WHERE user_id = {user_id} AND role = {job}")
            .delete()
            .await?;

        return Ok(());
    };
    offered(job, model_id).await?;
    db::query!(
        "INSERT INTO model_choices (user_id, role, model_id) VALUES ({user_id}, {job}, {model_id})
         ON CONFLICT (user_id, role) DO UPDATE SET model_id = excluded.model_id"
    )
    .insert()
    .await?;

    Ok(())
}

/// Puts a model into the short list of this person or takes it out.
pub async fn show(user_id: i64, model_id: i64, shown: bool) -> laravel::Result<()> {
    let done = db::query!(
        "INSERT INTO model_picks (user_id, model_id, shown)
         SELECT {user_id}, id, {shown} FROM available_models WHERE id = {model_id} AND purpose = 'chat'
         ON CONFLICT (user_id, model_id) DO UPDATE SET shown = excluded.shown"
    )
    .update()
    .await?;

    laravel::abort_if(done == 0, 404)
}

/// A model that can do this job, chosen for one time.
pub async fn offered(job: Job, id: i64) -> laravel::Result<AiModel> {
    if !offers(job, 0).await?.iter().any(|offer| offer.id == id) {
        laravel::abort!(
            422,
            "{}",
            lang::get!("This model is no longer available. Choose another one.")
        );
    }

    available(id).await
}

/// This very model, as long as it is connected.
pub async fn available(id: i64) -> laravel::Result<AiModel> {
    db::query!("SELECT * FROM available_models WHERE id = {id}")
        .select_one_as()
        .await?
        .or_abort(422)
}

/// The model a person asked for in their own words, like "Veo" or "google veo 3.1".
pub async fn named(job: Job, words: &str) -> laravel::Result<AiModel> {
    let words = words.to_lowercase();
    let offers = offers(job, 0).await?;
    let found = offers
        .iter()
        .filter(|offer| {
            let name = format!("{} {}", offer.maker, offer.name).to_lowercase();
            words.split_whitespace().all(|word| name.contains(word))
        })
        .min_by_key(|offer| (!offer.featured, offer.name.len()));
    let Some(id) = found.map(|offer| offer.id) else {
        let names: Vec<&str> = offers.iter().map(|offer| offer.name.as_str()).collect();
        laravel::abort!(422, "There is no such model here. There are: {}.", names.join(", "));
    };

    available(id).await
}
