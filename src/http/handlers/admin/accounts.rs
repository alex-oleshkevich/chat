use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;
use serde_json::json;

use crate::actions::budgets::month_start_ms;
use crate::actions::plans::{self, Standing};
use crate::actions::reports;
use crate::http::handlers::admin::overview::Month;
use crate::models::User;

#[derive(Serialize, db::FromRow)]
struct Platform {
    signup_open: bool,
    day_limit_nano: i64,
}

#[derive(Serialize, db::FromRow)]
struct Account {
    user_id: i64,
    name: String,
    email: String,
    blocked: bool,
    joined_at: i64,
    active_at: Option<i64>,
    people: i64,
    month_cost_nano: i64,
    plan_name: Option<String>,
}

#[laravel::input]
#[validate(anyone)]
pub struct PlatformForm {
    signup_open: bool,
    #[validate(min_value(0))]
    day_limit_nano: i64,
}

#[laravel::input]
#[validate(anyone)]
pub struct AccountForm {
    blocked: bool,
}

#[laravel::query]
pub struct AccountSearch {
    #[default]
    q: String,
}

async fn found(text: &str, id: Option<i64>) -> laravel::Result<Vec<Account>> {
    let start = month_start_ms();

    db::query!(
        "SELECT u.id AS user_id, u.name, u.email, u.blocked_at IS NOT NULL AS blocked, w.created_at AS joined_at,
           (SELECT p.name FROM subscriptions b JOIN plans p ON p.id = b.plan_id WHERE b.user_id = u.id AND b.state <> 'ended') AS plan_name,
           (SELECT max(created_at) FROM usage_calls c WHERE c.user_id = u.id) AS active_at,
           (SELECT count(*) FROM members o WHERE o.workspace_id = w.id AND o.disabled_at IS NULL) AS people,
           (SELECT coalesce(sum(s.nano), 0) FROM spending s WHERE s.user_id = u.id AND s.funding = 'platform_key' AND s.created_at >= {start}) AS month_cost_nano
         FROM users u JOIN members m ON m.user_id = u.id AND m.role = 'owner' JOIN workspaces w ON w.id = m.workspace_id
         WHERE ({id} IS NULL OR u.id = {id}) AND (instr(lower(u.email), {text}) > 0 OR instr(lower(u.name), {text}) > 0)
         ORDER BY u.id DESC LIMIT 200"
    )
    .select_as()
    .await
}

pub async fn index(Query(search): Query<AccountSearch>) -> laravel::Result<Page> {
    let platform: Option<Platform> = db::query!("SELECT signup_open, day_limit_nano FROM platform")
        .select_one_as()
        .await?;
    let accounts = found(&search.q.trim().to_lowercase(), None).await?;

    Ok(inertia::render(
        "Admin/Accounts",
        props! { platform, accounts, q => search.q },
    ))
}

pub async fn show(Params(id): Params<i64>, Query(query): Query<Month>) -> laravel::Result<Page> {
    let account = found("", Some(id)).await?.pop().or_abort(404)?;
    let report = reports::month(None, Some(id), &query.month).await?;

    let Standing {
        plan,
        subscription,
        own_keys,
        inside_nano,
        spent_nano,
        until,
        ..
    } = plans::standing(id).await?;
    let standing = json!({
        "plan_id": plan.map(|plan| plan.id),
        "source": subscription.as_ref().map(|subscription| &subscription.source),
        "state": subscription.as_ref().map(|subscription| &subscription.state),
        "ends": subscription.as_ref().is_some_and(|subscription| subscription.ends),
        "until": until,
        "inside_nano": inside_nano,
        "spent_nano": spent_nano,
        "own_keys": own_keys,
    });

    Ok(inertia::render(
        "Admin/Account",
        props! { account, report, standing, plans => plans::all().await?, history => plans::history(id).await? },
    ))
}

pub async fn update_platform(Valid(form): Valid<PlatformForm>) -> laravel::Result<Redirect> {
    db::query!("UPDATE platform SET signup_open = {form.signup_open}, day_limit_nano = {form.day_limit_nano}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn update(Params(id): Params<i64>, Valid(form): Valid<AccountForm>) -> laravel::Result<Redirect> {
    let account = User::find_or_fail(id).await?;
    let blocked_at = form
        .blocked
        .then(|| account.blocked_at.unwrap_or_else(|| laravel::now().timestamp()));
    db::query!("UPDATE users SET blocked_at = {blocked_at} WHERE id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}
