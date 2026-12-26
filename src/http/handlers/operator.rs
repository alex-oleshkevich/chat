use laravel::auth::Passwords;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{crypt, db};
use serde::Serialize;

use crate::actions::budgets::month_start_ms;
use crate::actions::{catalog, exports, reports};
use crate::http::handlers::passwords;
use crate::http::handlers::usage::Month;
use crate::models::{AiModel, Job, ProviderKind, Purpose, User};
use crate::support::clock::now_ms;

#[derive(Serialize, db::FromRow)]
struct Provider {
    id: i64,
    kind: ProviderKind,
    name: String,
    base_url: String,
    key_hint: String,
    checked_at: Option<i64>,
    problem: Option<String>,
    balance_nano: Option<i64>,
}

#[derive(Serialize, db::FromRow)]
struct ModelRole {
    role: Job,
    model_id: Option<i64>,
    spare_id: Option<i64>,
}

#[derive(Serialize, db::FromRow)]
struct Platform {
    signup_open: bool,
    new_workspace_limit_nano: i64,
    day_limit_nano: i64,
}

#[derive(Serialize, db::FromRow)]
struct Account {
    user_id: i64,
    name: String,
    email: String,
    blocked: bool,
    is_operator: bool,
    workspace_name: String,
    people: i64,
    month_cost_nano: i64,
    month_limit_nano: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlatformForm {
    signup_open: bool,
    #[validate(min_value(0))]
    new_workspace_limit_nano: i64,
    #[validate(min_value(0))]
    day_limit_nano: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ProviderForm {
    kind: ProviderKind,
    #[validate(max_length(80))]
    name: Option<String>,
    #[validate(max_length(300))]
    base_url: Option<String>,
    #[validate(max_length(500))]
    key: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ModelForm {
    provider_id: i64,
    #[validate(required, max_length(200))]
    slug: String,
    #[validate(required, max_length(80))]
    name: String,
    context_tokens: Option<i64>,
    max_output_tokens: Option<i64>,
    #[validate(between(0, 1_000_000_000))]
    input_pico: i64,
    #[validate(between(0, 1_000_000_000))]
    output_pico: i64,
    #[validate(between(0, 1_000_000_000))]
    cache_read_pico: i64,
    #[validate(between(0, 1_000_000_000))]
    cache_write_pico: i64,
    long_after_tokens: Option<i64>,
    #[validate(between(1, 100))]
    long_multiplier: i64,
    purpose: Purpose,
    sees_images: bool,
    uses_tools: bool,
    #[validate(between(0, 1_000_000_000_000))]
    unit_nano: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RoleForm {
    model_id: Option<i64>,
    spare_id: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct AccountForm {
    blocked: bool,
    #[validate(min_value(0))]
    month_limit_nano: Option<i64>,
}

#[laravel::query]
pub struct AccountSearch {
    #[default]
    q: String,
}

pub async fn index() -> laravel::Result<Page> {
    let providers: Vec<Provider> =
        db::query!("SELECT id, kind, name, base_url, key_hint, checked_at, problem, balance_nano FROM providers WHERE deleted_at IS NULL ORDER BY id")
            .select_as()
            .await?;
    let roles: Vec<ModelRole> = db::query!("SELECT role, model_id, spare_id FROM model_roles")
        .select_as()
        .await?;

    Ok(inertia::render(
        "Operator/Models",
        props! { providers, roles, models => AiModel::all().await? },
    ))
}

pub async fn spending(Query(query): Query<Month>) -> laravel::Result<Page> {
    let report = reports::month(None, None, &query.month).await?;

    Ok(inertia::render("Operator/Spending", props! { report }))
}

pub async fn download_spending(Query(query): Query<Month>) -> laravel::Result<Response> {
    let csv = reports::csv(None, &query.month).await?;

    Ok(exports::attachment(
        csv.into_bytes(),
        &format!("service {}", query.month),
        "csv",
    ))
}

pub async fn accounts(Query(search): Query<AccountSearch>) -> laravel::Result<Page> {
    let (text, start) = (search.q.trim().to_lowercase(), month_start_ms());

    let platform: Option<Platform> =
        db::query!("SELECT signup_open, new_workspace_limit_nano, day_limit_nano FROM platform")
            .select_one_as()
            .await?;
    let accounts: Vec<Account> = db::query!(
        "SELECT u.id AS user_id, u.name, u.email, u.blocked_at IS NOT NULL AS blocked, u.is_operator, w.name AS workspace_name,
           w.month_limit_nano,
           (SELECT count(*) FROM members o WHERE o.workspace_id = w.id AND o.disabled_at IS NULL) AS people,
           (SELECT coalesce(sum(s.nano), 0) FROM spending s WHERE s.workspace_id = w.id AND s.created_at >= {start}) AS month_cost_nano
         FROM users u JOIN members m ON m.user_id = u.id AND m.role = 'owner' JOIN workspaces w ON w.id = m.workspace_id
         WHERE instr(u.email, {text}) > 0 ORDER BY u.id DESC LIMIT 200"
    )
    .select_as()
    .await?;

    Ok(inertia::render(
        "Operator/Accounts",
        props! { platform, accounts, q => search.q },
    ))
}

pub async fn update_platform(Valid(form): Valid<PlatformForm>) -> laravel::Result<Redirect> {
    let PlatformForm {
        signup_open,
        new_workspace_limit_nano,
        day_limit_nano,
    } = form;

    db::query!(
        "UPDATE platform SET signup_open = {signup_open}, new_workspace_limit_nano = {new_workspace_limit_nano},
           day_limit_nano = {day_limit_nano}"
    )
    .update()
    .await?;

    Ok(Redirect::back())
}

pub async fn store_provider(Valid(form): Valid<ProviderForm>) -> laravel::Result<Redirect> {
    let kind = form.kind;
    let base_url = catalog::clean_url(kind, form.base_url.as_deref())?;
    let key = catalog::clean_key(kind, form.key.as_deref())?;
    catalog::fetch(kind, &base_url, key.as_deref()).await?;

    let name = form.name.unwrap_or_else(|| catalog::default_name(kind));
    let hint = key
        .as_deref()
        .filter(|key| key.len() >= 12)
        .map_or("", |key| &key[key.len() - 4..]);
    let sealed = key.as_deref().map(crypt::encrypt_string).transpose()?;
    let now = now_ms();

    db::query!(
        "INSERT INTO providers (kind, name, base_url, key_cipher, key_hint, created_at)
         VALUES ({kind}, {name}, {base_url}, {sealed}, {hint}, {now})"
    )
    .insert()
    .await?;

    Ok(Redirect::back())
}

pub async fn show_catalog(Params(id): Params<i64>) -> laravel::Result<Json<Vec<catalog::CatalogModel>>> {
    let row = db::query!("SELECT kind, base_url, key_cipher FROM providers WHERE id = {id} AND deleted_at IS NULL")
        .select_one()
        .await?
        .or_abort(404)?;
    let (kind, base_url, sealed): (ProviderKind, String, Option<String>) = (
        row.try_get("kind")?,
        row.try_get("base_url")?,
        row.try_get("key_cipher")?,
    );
    let key = sealed.as_deref().map(crypt::decrypt_string).transpose()?;

    Ok(Json(catalog::fetch(kind, &base_url, key.as_deref()).await?))
}

pub async fn destroy_provider(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let now = now_ms();

    db::transaction(async |_| {
        db::query!("UPDATE providers SET deleted_at = {now}, key_cipher = NULL WHERE id = {id}")
            .update()
            .await?;
        db::query!(
            "UPDATE ai_models SET deleted_at = {now}, is_default = 0 WHERE provider_id = {id} AND deleted_at IS NULL"
        )
        .update()
        .await?;

        Ok(())
    })
    .await?;

    Ok(Redirect::back())
}

pub async fn store_model(Valid(form): Valid<ModelForm>) -> laravel::Result<Redirect> {
    let (provider_id, slug, now) = (form.provider_id, &form.slug, now_ms());

    let known = db::query!("SELECT id FROM available_models WHERE provider_id = {provider_id} AND slug = {slug}")
        .scalar::<i64>()
        .await?;
    if known.is_some() {
        invalid!(slug => "This model is already connected.");
    }

    db::query!(
        "INSERT INTO ai_models (provider_id, slug, name, input_pico, output_pico, cache_read_pico, cache_write_pico,
           long_after_tokens, long_multiplier, context_tokens, max_output_tokens, kind, sees_images, uses_tools,
           unit_nano, checked_at, is_default, created_at)
         SELECT id, {slug}, {form.name}, {form.input_pico}, {form.output_pico}, {form.cache_read_pico}, {form.cache_write_pico},
           {form.long_after_tokens}, {form.long_multiplier}, {form.context_tokens}, {form.max_output_tokens},
           {form.purpose}, {form.sees_images}, {form.uses_tools}, {form.unit_nano}, {now},
           {form.purpose} = 'chat' AND NOT EXISTS (SELECT 1 FROM ai_models WHERE is_default = 1 AND deleted_at IS NULL), {now}
         FROM providers WHERE id = {provider_id} AND deleted_at IS NULL"
    )
    .insert()
    .await?;

    Ok(Redirect::back())
}

pub async fn update_role(Params(role): Params<Job>, Valid(form): Valid<RoleForm>) -> laravel::Result<Redirect> {
    let RoleForm { model_id, spare_id } = form;
    let purpose = role.purpose();
    for id in [model_id, spare_id].into_iter().flatten() {
        let fits = db::query!("SELECT id FROM available_models WHERE id = {id} AND purpose = {purpose}")
            .scalar::<i64>()
            .await?;
        laravel::abort_if(fits.is_none(), 422)?;
    }

    db::query!(
        "INSERT INTO model_roles (role, model_id, spare_id) VALUES ({role}, {model_id}, {spare_id})
         ON CONFLICT (role) DO UPDATE SET model_id = excluded.model_id, spare_id = excluded.spare_id"
    )
    .insert()
    .await?;

    Ok(Redirect::back())
}

pub async fn check() -> laravel::Result<Redirect> {
    catalog::check_all().await?;

    Ok(Redirect::back())
}

pub async fn make_default(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    AiModel::pick(Some(id)).await?;

    db::transaction(async |_| {
        db::query!("UPDATE ai_models SET is_default = 0 WHERE is_default = 1")
            .update()
            .await?;
        db::query!("UPDATE ai_models SET is_default = 1 WHERE id = {id}")
            .update()
            .await?;

        Ok(())
    })
    .await?;

    Ok(Redirect::back())
}

pub async fn destroy_model(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let now = now_ms();

    db::query!(
        "UPDATE model_roles SET model_id = nullif(model_id, {id}), spare_id = nullif(spare_id, {id})
         WHERE {id} IN (model_id, spare_id)"
    )
    .update()
    .await?;

    db::query!("UPDATE ai_models SET deleted_at = {now}, is_default = 0 WHERE id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn update_account(Params(id): Params<i64>, Valid(form): Valid<AccountForm>) -> laravel::Result<Redirect> {
    let AccountForm {
        blocked,
        month_limit_nano,
    } = form;
    let account = User::find_or_fail(id).await?;
    if account.is_operator && blocked {
        invalid!(blocked => "An operator cannot be blocked here.");
    }

    let blocked_at = blocked.then(|| account.blocked_at.unwrap_or_else(|| laravel::now().timestamp()));
    db::transaction(async |_| {
        db::query!("UPDATE users SET blocked_at = {blocked_at} WHERE id = {id}")
            .update()
            .await?;
        db::query!(
            "UPDATE workspaces SET month_limit_nano = {month_limit_nano}
             WHERE id IN (SELECT workspace_id FROM members WHERE user_id = {id} AND role = 'owner')"
        )
        .update()
        .await?;

        Ok(())
    })
    .await?;

    Ok(Redirect::back())
}

pub async fn store_reset_link(passwords: Passwords<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let account = User::find_or_fail(id).await?;

    passwords
        .send_reset_link_with(&account.email, async |user, token| {
            let link = route!(passwords::edit, token = &token, email = &user.email)?;

            inertia::flash("reset_link", link.to_string())
        })
        .await?;

    Ok(Redirect::back())
}
