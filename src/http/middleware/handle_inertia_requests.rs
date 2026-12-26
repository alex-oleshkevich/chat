use laravel::inertia::{self, Config, Props, props};
use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;
use serde_json::json;

use crate::http::handlers::chats;
use crate::models::{Role, Seat, User};

#[derive(Serialize, db::FromRow)]
struct WorkspaceItem {
    id: i64,
    name: String,
    role: Role,
}

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let status = request
            .session()
            .ok()
            .and_then(|session| session.get::<String>("status"));
        let user: Option<User> = request.user().await?;

        let Some(user) = user else {
            return Ok(
                props! { name => laravel::config().app.name.clone(), locale => lang::locale(), status, user => None::<User> },
            );
        };

        Ok(props! {
            name => laravel::config().app.name.clone(),
            locale => lang::locale(),
            status,
            user => shared_user(&user),
            workspace => inertia::lazy({
                let user = user.clone();
                async move || {
                    let (seat, user_id) = (Seat::of(&user).await?, user.id);
                    let all: Vec<WorkspaceItem> = db::query!(
                        "SELECT w.id, w.name, m.role FROM members m JOIN workspaces w ON w.id = m.workspace_id
                         WHERE m.user_id = {user_id} AND m.disabled_at IS NULL ORDER BY m.role = 'owner' DESC, w.id"
                    )
                    .select_as()
                    .await?;

                    Ok::<_, laravel::Error>(json!({ "id": seat.workspace_id, "name": seat.workspace_name, "role": seat.role, "all": all }))
                }
            }),
            sidebar => inertia::lazy(async move || chats::sidebar(&user, &Seat::of(&user).await?).await),
        })
    }

    fn configure(&self, config: Config) -> Config {
        config.encrypt_history(true)
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}

// Customers never learn that an operator area exists, so the key is absent rather than false.
fn shared_user(user: &User) -> serde_json::Value {
    let mut shared = json!({ "name": user.name, "email": user.email, "verified": user.email_verified_at.is_some() });
    if user.is_operator {
        shared["is_operator"] = json!(true);
    }

    shared
}
