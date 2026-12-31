use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;
use serde_json::json;

use crate::actions::budgets::month_start_ms;
use crate::actions::plans::{self, Standing};
use crate::actions::{payments, reports};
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
    requests: i64,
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
    #[validate(min_length(1), max_length(100))]
    name: Option<String>,
    blocked: bool,
}

#[laravel::query]
pub struct AccountSearch {
    #[default]
    q: String,
    #[default]
    sort: String,
    #[default]
    page: i64,
}

// SQLite lower() only folds ASCII. GLOB character sets also handle Cyrillic names.
fn search_pattern(text: &str) -> String {
    let mut pattern = String::from("*");
    for c in text.chars() {
        match c {
            '*' | '?' | '[' | ']' => pattern.push_str(&format!("[{c}]")),
            c if c.is_alphabetic() => {
                let upper = c.to_uppercase().to_string();
                if upper.chars().count() == 1 && !upper.starts_with(c) {
                    pattern.push_str(&format!("[{c}{upper}]"));
                } else {
                    pattern.push(c);
                }
            }
            _ => pattern.push(c),
        }
    }
    pattern.push('*');
    pattern
}

async fn found(text: &str, id: Option<i64>, sort: &str, page: i64) -> laravel::Result<Vec<Account>> {
    let start = month_start_ms();
    let pattern = search_pattern(text);
    let offset = page.saturating_sub(1).saturating_mul(50);

    db::query!(
        "SELECT * FROM (SELECT u.id AS user_id, u.name, u.email, u.blocked_at IS NOT NULL AS blocked, coalesce(w.created_at, unixepoch(u.created_at) * 1000, 0) AS joined_at,
           (SELECT count(*) FROM usage_calls c WHERE c.user_id=u.id AND c.created_at >= {start}) AS requests,
           (SELECT p.name FROM subscriptions b JOIN plans p ON p.id = b.plan_id WHERE b.user_id = u.id AND b.state <> 'ended') AS plan_name,
           (SELECT max(created_at) FROM usage_calls c WHERE c.user_id = u.id) AS active_at,
           (SELECT count(*) FROM members o WHERE o.workspace_id = w.id AND o.disabled_at IS NULL) AS people,
           (SELECT coalesce(sum(s.nano), 0) FROM spending s WHERE s.user_id = u.id AND s.funding = 'platform_key' AND s.created_at >= {start}) AS month_cost_nano
         FROM users u LEFT JOIN workspaces w ON w.id = (SELECT min(workspace_id) FROM members WHERE user_id=u.id AND role='owner')
         WHERE ({id} IS NULL OR u.id = {id}) AND (CAST(u.id AS TEXT)={text} OR u.email GLOB {pattern} OR u.name GLOB {pattern}))
         ORDER BY CASE WHEN {sort}='name' THEN name END COLLATE NOCASE,
         CASE WHEN {sort}='plan' THEN plan_name END,
         CASE WHEN {sort}='calls' THEN requests END DESC,
         CASE WHEN {sort}='cost' THEN month_cost_nano END DESC,
         user_id DESC LIMIT 51 OFFSET {offset}"
    )
    .select_as()
    .await
}

pub async fn index(Query(search): Query<AccountSearch>) -> laravel::Result<Page> {
    let platform: Option<Platform> = db::query!("SELECT signup_open, day_limit_nano FROM platform")
        .select_one_as()
        .await?;
    let page = search.page.max(1);
    let mut accounts = found(
        &search.q.trim().trim_start_matches('#').to_lowercase(),
        None,
        &search.sort,
        page,
    )
    .await?;
    let more = accounts.len() > 50;
    accounts.truncate(50);

    Ok(inertia::render(
        "Admin/Accounts",
        props! { platform, accounts, page, more, sort => search.sort, q => search.q },
    ))
}

pub async fn show(Params(id): Params<i64>, Query(query): Query<Month>) -> laravel::Result<Page> {
    let account = found("", Some(id), "", 1).await?.pop().or_abort(404)?;
    let report = reports::month(None, Some(id), &query.month).await?;
    let costs = reports::costs(Some(id), &query.month).await?;

    let Standing {
        plan,
        subscription,
        own_keys,
        inside_nano,
        spent_nano,
        until,
        ..
    } = plans::standing(id).await?;
    let (start, end) = reports::bounds(&query.month);
    let computer_seconds = db::query!("SELECT coalesce(sum(seconds),0) FROM computer_runs WHERE user_id={id} AND started_at >= {start} AND started_at < {end}").scalar::<i64>().await?;
    let standing = json!({
        "plan_id": plan.map(|plan| plan.id),
        "source": subscription.as_ref().map(|subscription| &subscription.source),
        "paid_by": subscription.as_ref().and_then(|subscription| Some(subscription.gateway()?.name())),
        "priced": payments::priced_here(subscription.as_ref()),
        "state": subscription.as_ref().map(|subscription| &subscription.state),
        "ends": subscription.as_ref().is_some_and(|subscription| subscription.ends),
        "until": until,
        "inside_nano": inside_nano,
        "spent_nano": spent_nano,
        "own_keys": own_keys,
    });

    Ok(inertia::render(
        "Admin/Account",
        props! { account, computer_seconds, report, costs, standing, plans => plans::all().await?, history => plans::history(id).await? },
    ))
}

pub async fn update_platform(Valid(form): Valid<PlatformForm>) -> laravel::Result<Redirect> {
    db::query!("UPDATE platform SET signup_open = {form.signup_open}, day_limit_nano = {form.day_limit_nano}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn update(
    Params(id): Params<i64>,
    session: Session,
    Valid(form): Valid<AccountForm>,
) -> laravel::Result<Redirect> {
    let admin = crate::actions::admins::current(&session).await?.or_abort(404)?;
    let account = User::find_or_fail(id).await?;
    let blocked_at = form
        .blocked
        .then(|| account.blocked_at.unwrap_or_else(|| laravel::now().timestamp()));
    let name = form.name.as_deref().map(str::trim).unwrap_or(&account.name);
    if name.is_empty() {
        laravel::abort!(422, "Name required");
    }
    db::query!("UPDATE users SET name={name}, blocked_at = {blocked_at} WHERE id = {id}")
        .update()
        .await?;

    tracing::info!(
        admin_id = admin.id,
        user_id = id,
        blocked = form.blocked,
        "admin updated account"
    );
    Ok(Redirect::back())
}
