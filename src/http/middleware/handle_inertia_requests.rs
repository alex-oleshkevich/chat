use laravel::inertia::{self, Config, Props, props};
use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;
use serde_json::json;

use crate::actions::{admins, plans};
use crate::http::handlers::chats;
use crate::models::{AiModel, Job, Purpose, Role, Seat, User};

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
        if request.uri().path().starts_with("/admin") {
            let admin = match request.session() {
                Ok(session) => admins::current(session).await?,
                Err(_) => None,
            };

            return Ok(
                props! { name => laravel::config().app.name.clone(), locale => lang::locale(), status, admin, user => None::<User> },
            );
        }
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
            user => json!({ "name": user.name, "email": user.email, "timezone": user.timezone }),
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
            plan => inertia::lazy({
                let user_id = user.id;
                async move || {
                    let standing = plans::standing(user_id).await?;

                    Ok::<_, laravel::Error>(json!({
                        "name": standing.plan.as_ref().map(|plan| &plan.name),
                        "percent": standing.percent(),
                        "until": standing.until,
                        "own_keys": standing.own_keys,
                        "computer": crate::actions::computers::hours(&standing)>0 && db::query!("SELECT computers_enabled FROM platform").scalar::<bool>().await?.unwrap_or(false),
                    }))
                }
            }),
            voice => inertia::lazy({
                let user_id=user.id;
                async move || {
                let ids=plans::allowed_models(user_id).await?;
                let made_for: Vec<Purpose> =
                    db::query!("SELECT DISTINCT purpose FROM available_models WHERE purpose IN ('speech', 'transcription') AND ({ids}='[]' OR id IN (SELECT value FROM json_each({ids})))")
                        .select_as()
                        .await?;

                Ok::<_, laravel::Error>(json!({
                    "hears": made_for.contains(&Purpose::Transcription),
                    "speaks": made_for.contains(&Purpose::Speech),
                }))
            }}),
            internet => inertia::lazy({
                let user_id = user.id;
                async move || Ok::<_, laravel::Error>(json!(AiModel::job_for(user_id, Job::Search).await.is_ok()))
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
