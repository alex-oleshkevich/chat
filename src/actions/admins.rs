use laravel::hash::{self, Password, PasswordHash};
use laravel::prelude::*;
use laravel::{db, url};
use serde::Serialize;

use crate::http::handlers::admin::sessions::welcome;
use crate::support::clock::now_ms;

const KEY: &str = "admin";
const SHIFT_MS: i64 = 12 * 60 * 60 * 1000;
const LINK_DAYS: i64 = 3;

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Admin {
    pub id: i64,
    pub name: String,
    pub email: String,
    #[serde(skip)]
    pub version: i64,
}

/// The admin signed in with this session. A new password or a closed access ends every older session.
pub async fn current(session: &Session) -> laravel::Result<Option<Admin>> {
    let Some((id, version, until)) = session.get::<(i64, i64, i64)>(KEY) else {
        return Ok(None);
    };
    if until < now_ms() {
        return Ok(None);
    }

    db::query!(
        "SELECT id, name, email, version FROM admins
         WHERE id = {id} AND version = {version} AND password IS NOT NULL AND disabled_at IS NULL"
    )
    .select_one_as()
    .await
}

fn enter(session: &Session, id: i64, version: i64) -> laravel::Result<()> {
    session.regenerate()?;
    session.put(KEY, (id, version, now_ms() + SHIFT_MS));

    Ok(())
}

pub fn leave(session: &Session) -> laravel::Result<()> {
    session.forget(KEY);
    session.regenerate()
}

pub async fn sign_in(session: &Session, email: &str, password: &Password) -> laravel::Result<bool> {
    let row = db::query!(
        "SELECT id, version, password FROM admins WHERE email = {email} AND password IS NOT NULL AND disabled_at IS NULL"
    )
    .select_one()
    .await?;
    let stored: Option<PasswordHash> = row.as_ref().map(|row| row.try_get("password")).transpose()?;
    let (Some(row), Some(stored)) = (row, stored) else {
        // An unknown address must take as long to refuse as a wrong password.
        hash::make(password).await?;
        return Ok(false);
    };
    if !hash::check(password, stored).await {
        return Ok(false);
    }

    let (id, now): (i64, i64) = (row.try_get("id")?, now_ms());
    db::query!("UPDATE admins SET seen_at = {now} WHERE id = {id}")
        .update()
        .await?;
    enter(session, id, row.try_get("version")?)?;

    Ok(true)
}

/// Adds a person or resets their access. The link in return lets them choose a password, once.
pub async fn invite(email: &str, name: &str) -> laravel::Result<String> {
    let (email, now) = (email.trim().to_lowercase(), now_ms());
    let row = db::query!(
        "INSERT INTO admins (name, email, created_at) VALUES ({name}, {email}, {now})
         ON CONFLICT (email) DO UPDATE SET password = NULL, version = admins.version + 1, disabled_at = NULL
         RETURNING id, version"
    )
    .select_one()
    .await?
    .or_abort(500)?;
    let (id, version): (i64, i64) = (row.try_get("id")?, row.try_get("version")?);

    Ok(url::temporary_signed_route(welcome, LINK_DAYS.days(), (id, version))?.to_string())
}

pub async fn invited(id: i64, version: i64) -> laravel::Result<Admin> {
    db::query!(
        "SELECT id, name, email, version FROM admins
         WHERE id = {id} AND version = {version} AND password IS NULL AND disabled_at IS NULL"
    )
    .select_one_as()
    .await?
    .or_abort(404)
}

pub async fn choose_password(session: &Session, admin: &Admin, password: &Password) -> laravel::Result<()> {
    let (id, version, now) = (admin.id, admin.version, now_ms());
    let sealed = hash::make(password).await?;
    let sealed = sealed.as_str();

    let chosen = db::query!(
        "UPDATE admins SET password = {sealed}, version = version + 1, seen_at = {now}
         WHERE id = {id} AND version = {version} AND password IS NULL"
    )
    .update()
    .await?;
    laravel::abort_if(chosen == 0, 404)?;

    enter(session, id, version + 1)
}
