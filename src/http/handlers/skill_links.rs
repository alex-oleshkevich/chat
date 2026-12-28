use laravel::prelude::*;
use laravel::{mail, url};
use serde_json::Value;

use crate::actions::skill_links;
use crate::actions::skills::{self, Skill};
use crate::http::handlers::open_skills;
use crate::mail::SkillShared;
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct Opening {
    for_all: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Invitation {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: String,
}

async fn own(user: &User, uid: &str) -> laravel::Result<Skill> {
    let seat = Seat::of(user).await?;
    let skill = skills::find(user, &seat, uid).await?;
    laravel::abort_unless(skill.mine, 403)?;

    Ok(skill)
}

pub async fn show(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Value>> {
    Ok(Json(skill_links::described(&own(&user, &uid).await?).await?))
}

pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<Opening>,
) -> laravel::Result<Json<Value>> {
    let skill = own(&user, &uid).await?;
    skill_links::open(&skill, form.for_all).await?;

    Ok(Json(skill_links::described(&skill).await?))
}

pub async fn destroy(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Value>> {
    let skill = own(&user, &uid).await?;
    skill_links::close(&skill).await?;

    Ok(Json(skill_links::described(&skill).await?))
}

pub async fn store_person(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<Invitation>,
) -> laravel::Result<Json<Value>> {
    let skill = own(&user, &uid).await?;
    if let Some(token) = skill_links::invite(&skill, &form.email).await? {
        let letter = SkillShared {
            inviter: user.name.clone(),
            title: skill.title.clone(),
            url: url::route(open_skills::show, token)?.to_string(),
        };
        mail::to(form.email.as_str()).queue(letter).await?;
    }

    Ok(Json(skill_links::described(&skill).await?))
}

pub async fn destroy_person(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
) -> laravel::Result<Json<Value>> {
    let skill = own(&user, &uid).await?;
    skill_links::remove(&skill, id).await?;

    Ok(Json(skill_links::described(&skill).await?))
}
