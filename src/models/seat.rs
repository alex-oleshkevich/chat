use laravel::db;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::models::User;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Owner,
    Admin,
    Member,
}

/// A person's place in the workspace they have open.
#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Seat {
    pub workspace_id: i64,
    pub workspace_name: String,
    pub user_id: i64,
    pub role: Role,
    pub month_limit_nano: Option<i64>,
    pub workspace_limit_nano: Option<i64>,
}

impl Seat {
    pub async fn of(user: &User) -> laravel::Result<Self> {
        let (user_id, open) = (user.id, user.workspace_id);

        db::query!(
            "SELECT w.id AS workspace_id, w.name AS workspace_name, m.user_id, m.role, m.month_limit_nano,
               w.month_limit_nano AS workspace_limit_nano
             FROM members m JOIN workspaces w ON w.id = m.workspace_id
             WHERE m.user_id = {user_id} AND m.disabled_at IS NULL
             ORDER BY w.id IS {open} DESC, m.role = 'owner' DESC LIMIT 1"
        )
        .select_one_as()
        .await?
        .or_abort(403)
    }

    pub async fn in_workspace(user: &User, workspace_id: i64) -> laravel::Result<Self> {
        let user_id = user.id;

        db::query!(
            "SELECT w.id AS workspace_id, w.name AS workspace_name, m.user_id, m.role, m.month_limit_nano,
               w.month_limit_nano AS workspace_limit_nano
             FROM members m JOIN workspaces w ON w.id = m.workspace_id
             WHERE m.user_id = {user_id} AND w.id = {workspace_id} AND m.disabled_at IS NULL"
        )
        .select_one_as()
        .await?
        .or_abort(403)
    }

    pub async fn manager(user: &User) -> laravel::Result<Self> {
        let seat = Self::of(user).await?;

        laravel::abort_if(seat.role == Role::Member, 404)?;

        Ok(seat)
    }
}
