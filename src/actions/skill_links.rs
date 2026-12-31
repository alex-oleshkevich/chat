use laravel::prelude::*;
use laravel::{db, lang, str};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::skills::{self, Draft, Field, Skill};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const MOST_PEOPLE: i64 = 200;

/// A skill behind a link, in its latest version.
#[derive(db::FromRow)]
pub struct Opened {
    skill_id: i64,
    uid: String,
    user_id: i64,
    workspace_id: i64,
    for_all: bool,
    pub number: i64,
    pub title: String,
    pub about: String,
    pub instructions: String,
    #[db(json)]
    pub fields: Vec<Field>,
}

#[derive(Serialize, db::FromRow)]
struct Link {
    token: String,
    for_all: bool,
}

#[derive(Serialize, db::FromRow)]
struct Someone {
    id: i64,
    email: String,
}

pub async fn described(skill: &Skill) -> laravel::Result<Value> {
    let id = skill.id;
    let link: Option<Link> = db::query!("SELECT token, for_all FROM skill_links WHERE skill_id = {id}")
        .select_one_as()
        .await?;
    let people: Vec<Someone> = db::query!("SELECT id, email FROM skill_people WHERE skill_id = {id} ORDER BY id")
        .select_as()
        .await?;

    Ok(json!({ "link": link, "people": people }))
}

pub async fn open(skill: &Skill, for_all: bool) -> laravel::Result<()> {
    let (id, token, now) = (skill.id, str::random(32), now_ms());
    db::query!(
        "INSERT INTO skill_links (skill_id, token, for_all, created_at) VALUES ({id}, {token}, {for_all}, {now})
         ON CONFLICT (skill_id) DO UPDATE SET for_all = excluded.for_all"
    )
    .insert()
    .await?;

    Ok(())
}

/// The address dies with the link, and copies that people took stay with them.
pub async fn close(skill: &Skill) -> laravel::Result<()> {
    let id = skill.id;
    db::query!("DELETE FROM skill_links WHERE skill_id = {id}")
        .delete()
        .await?;

    Ok(())
}

/// Lets the owner of this address in. Gives the token for a letter, or nothing when they are on the list already.
pub async fn invite(skill: &Skill, email: &str) -> laravel::Result<Option<String>> {
    let (id, now) = (skill.id, now_ms());
    let token = db::query!("SELECT token FROM skill_links WHERE skill_id = {id} AND NOT for_all")
        .scalar::<String>()
        .await?
        .or_abort(404)?;
    let others = db::query!("SELECT count(*) FROM skill_people WHERE skill_id = {id} AND email <> {email}")
        .scalar::<i64>()
        .await?;
    if others >= Some(MOST_PEOPLE) {
        laravel::abort!(
            422,
            "{}",
            lang::get!("A skill can be shared with :count people at most.", count = MOST_PEOPLE)
        );
    }
    let added = db::query!(
        "INSERT INTO skill_people (skill_id, email, created_at) VALUES ({id}, {email}, {now})
         ON CONFLICT (skill_id, email) DO NOTHING RETURNING id"
    )
    .insert_returning_id()
    .await?;

    Ok(added.map(|_| token))
}

pub async fn remove(skill: &Skill, person_id: i64) -> laravel::Result<()> {
    let id = skill.id;
    db::query!("DELETE FROM skill_people WHERE id = {person_id} AND skill_id = {id}")
        .delete()
        .await?;

    Ok(())
}

pub async fn find(token: &str) -> laravel::Result<Opened> {
    db::query!(
        "SELECT s.id AS skill_id, s.uid, s.user_id, s.workspace_id, l.for_all, v.number, v.title, v.about, v.instructions, v.fields
         FROM skill_links l JOIN skills s ON s.id = l.skill_id AND s.deleted_at IS NULL
         JOIN users u ON u.id = s.user_id AND u.blocked_at IS NULL
         JOIN members m ON m.workspace_id = s.workspace_id AND m.user_id = s.user_id AND m.disabled_at IS NULL
         JOIN skill_versions v ON v.skill_id = s.id
           AND v.number = (SELECT max(number) FROM skill_versions WHERE skill_id = s.id)
         WHERE l.token = {token}"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

impl Opened {
    pub async fn is_open_to(&self, user: Option<&User>) -> laravel::Result<bool> {
        if self.for_all {
            return Ok(true);
        }
        let Some(user) = user.filter(|user| user.blocked_at.is_none()) else {
            return Ok(false);
        };
        let id = self.skill_id;
        let invited =
            db::query!("SELECT EXISTS (SELECT 1 FROM skill_people WHERE skill_id = {id} AND email = {user.email})")
                .scalar::<bool>()
                .await?;

        Ok(user.id == self.user_id || invited.unwrap_or(false))
    }

    /// Puts a copy among the skills of this person. The same version is never taken twice.
    pub async fn take(self, user: &User, seat: &Seat) -> laravel::Result<String> {
        if self.user_id == user.id && self.workspace_id == seat.workspace_id {
            return Ok(self.uid);
        }
        let (uid, now) = (str::ulid().to_string().to_lowercase(), now_ms());
        let (user_id, workspace_id) = (user.id, seat.workspace_id);
        let (from, number) = (self.uid, self.number);
        let draft = Draft {
            title: self.title,
            about: self.about,
            instructions: self.instructions,
            fields: self.fields,
        };

        turn::write(async |_| {
            let id = db::query!(
                "INSERT INTO skills (uid, workspace_id, user_id, taken_from, taken_number, created_at, updated_at)
                 VALUES ({uid}, {workspace_id}, {user_id}, {from}, {number}, {now}, {now})
                 ON CONFLICT DO NOTHING RETURNING id"
            )
            .insert_returning_id()
            .await?;
            let Some(id) = id else {
                return db::query!(
                    "SELECT uid FROM skills WHERE user_id = {user_id} AND workspace_id = {workspace_id}
                       AND taken_from = {from} AND taken_number = {number} AND deleted_at IS NULL"
                )
                .scalar::<String>()
                .await?
                .or_abort(404);
            };
            skills::write(id, &draft, &user.name).await?;

            Ok(uid)
        })
        .await
    }
}
