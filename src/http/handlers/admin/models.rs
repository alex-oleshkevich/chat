use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{crypt, db};
use serde::Serialize;

use crate::actions::catalog;
use crate::http::handlers::admin::plans;
use crate::models::{AiModel, Job, ProviderKind, Purpose};
use crate::support::clock::now_ms;
use crate::support::turn;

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

#[laravel::input]
#[validate(anyone)]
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
#[validate(anyone)]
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
    #[serde(default)]
    thinks: bool,
    #[validate(between(0, 1_000_000_000_000))]
    unit_nano: Option<i64>,
}

#[laravel::input]
#[validate(anyone)]
pub struct RoleForm {
    model_id: Option<i64>,
    spare_id: Option<i64>,
}

#[laravel::input]
#[validate(anyone)]
pub struct OpenForm {
    open: bool,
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
        "Admin/Models",
        props! { providers, roles, models => AiModel::all().await?, markups => plans::markups().await? },
    ))
}

pub async fn store_provider(Valid(form): Valid<ProviderForm>) -> laravel::Result<Redirect> {
    let kind = form.kind;
    let base_url = catalog::clean_url(kind, form.base_url.as_deref())?;
    let key = catalog::clean_key(kind, form.key.as_deref())?;
    let found = catalog::offers(kind, &base_url, key.as_deref()).await?;

    let name = form.name.unwrap_or_else(|| catalog::default_name(kind));
    let hint = key.as_deref().map_or("", catalog::hint);
    let sealed = key.as_deref().map(crypt::encrypt_string).transpose()?;
    let now = now_ms();

    let id = db::query!(
        "INSERT INTO providers (kind, name, base_url, key_cipher, key_hint, created_at)
         VALUES ({kind}, {name}, {base_url}, {sealed}, {hint}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;
    catalog::refresh(id, kind, &found, now).await?;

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

    Ok(Json(catalog::offers(kind, &base_url, key.as_deref()).await?))
}

pub async fn destroy_provider(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let now = now_ms();

    turn::write(async |_| {
        db::query!("UPDATE providers SET deleted_at = {now}, key_cipher = NULL WHERE id = {id}")
            .update()
            .await?;
        db::query!(
            "UPDATE ai_models SET deleted_at = {now}, is_default = false WHERE provider_id = {id} AND deleted_at IS NULL"
        )
        .update()
        .await?;

        leave_roles().await
    })
    .await?;

    Ok(Redirect::back())
}

/// A removed model leaves its place in every role.
async fn leave_roles() -> laravel::Result<()> {
    db::query!(
        "UPDATE model_roles SET model_id = (SELECT id FROM available_models WHERE id = model_roles.model_id),
           spare_id = (SELECT id FROM available_models WHERE id = model_roles.spare_id)"
    )
    .update()
    .await?;

    Ok(())
}

pub async fn store_model(Valid(form): Valid<ModelForm>) -> laravel::Result<Redirect> {
    let (provider_id, now) = (form.provider_id, now_ms());
    let seller = db::query!("SELECT kind FROM providers WHERE id = {provider_id} AND deleted_at IS NULL")
        .scalar::<ProviderKind>()
        .await?
        .or_abort(404)?;
    let sold = !matches!(seller, ProviderKind::Openrouter | ProviderKind::Compatible);
    if sold && form.purpose == Purpose::Chat && form.input_pico.min(form.output_pico) == 0 {
        invalid!(input_pico => "Set the price, or the answers of this model would count as free.");
    }

    turn::write(async |_| connect(&form, now).await).await?;

    Ok(Redirect::back())
}

async fn connect(form: &ModelForm, now: i64) -> laravel::Result<()> {
    let (provider_id, slug) = (form.provider_id, &form.slug);
    let known = db::query!("SELECT featured FROM available_models WHERE provider_id = {provider_id} AND slug = {slug}")
        .scalar::<bool>()
        .await?;
    if known == Some(true) {
        invalid!(slug => "This model is already connected.");
    }
    if known.is_some() {
        db::query!(
            "UPDATE ai_models SET featured = true, name = {form.name},
               is_default = (kind = 'chat' AND NOT EXISTS (SELECT 1 FROM ai_models WHERE is_default AND deleted_at IS NULL))
             WHERE provider_id = {provider_id} AND slug = {slug} AND deleted_at IS NULL"
        )
        .update()
        .await?;
    } else {
        db::query!(
        "INSERT INTO ai_models (provider_id, slug, name, input_pico, output_pico, cache_read_pico, cache_write_pico,
           long_after_tokens, long_multiplier, context_tokens, max_output_tokens, kind, sees_images, uses_tools,
           thinks, unit_nano, checked_at, is_default, created_at)
         SELECT id, {slug}, {form.name}, {form.input_pico}, {form.output_pico}, {form.cache_read_pico}, {form.cache_write_pico},
           {form.long_after_tokens}, {form.long_multiplier}, {form.context_tokens}, {form.max_output_tokens},
           {form.purpose}, {form.sees_images}, {form.uses_tools}, {form.thinks}, {form.unit_nano}, {now},
           {form.purpose} = 'chat' AND NOT EXISTS (SELECT 1 FROM ai_models WHERE is_default AND deleted_at IS NULL), {now}
         FROM providers WHERE id = {provider_id} AND deleted_at IS NULL"
    )
    .insert()
    .await?;
    }
    // The first model for a job takes it at once, as it would be used for it anyway.
    db::query!(
        "INSERT INTO model_roles (role, model_id)
         SELECT purpose, id FROM available_models WHERE provider_id = {provider_id} AND slug = {slug} AND purpose <> 'chat'
         ON CONFLICT (role) DO UPDATE SET model_id = excluded.model_id WHERE model_roles.model_id IS NULL"
    )
    .insert()
    .await?;

    Ok(())
}

pub async fn update_role(Params(role): Params<Job>, Valid(form): Valid<RoleForm>) -> laravel::Result<Redirect> {
    let RoleForm { model_id, spare_id } = form;
    let purpose = role.purpose();
    laravel::abort_if(role == Job::Chat && model_id.is_none(), 422)?;
    // The model of the usual chat is the default one, and only its spare is written here.
    let own = model_id.filter(|_| role != Job::Chat);
    turn::write(async |_| {
        for id in [model_id, spare_id].into_iter().flatten() {
            let fits = db::query!(
                "SELECT id FROM available_models WHERE id = {id} AND purpose = {purpose}
               AND ({role} <> 'free' OR (input_pico = 0 AND output_pico = 0 AND NOT is_default))
               AND ({role} NOT IN ('chat', 'free') OR NOT EXISTS (SELECT 1 FROM model_roles r
                 WHERE r.role IN ('chat', 'free') AND r.role <> {role} AND {id} IN (r.model_id, r.spare_id)))"
            )
            .scalar::<i64>()
            .await?;
            laravel::abort_if(fits.is_none(), 422)?;
        }

        db::query!(
            "INSERT INTO model_roles (role, model_id, spare_id) VALUES ({role}, {own}, {spare_id})
             ON CONFLICT (role) DO UPDATE SET model_id = excluded.model_id, spare_id = excluded.spare_id"
        )
        .insert()
        .await?;
        db::query!("UPDATE ai_models SET featured = true WHERE id IN ({model_id}, {spare_id})")
            .update()
            .await?;
        if role == Job::Chat {
            db::query!("UPDATE ai_models SET is_default = false WHERE is_default AND id <> {model_id}")
                .update()
                .await?;
            db::query!("UPDATE ai_models SET is_default = true WHERE id = {model_id}")
                .update()
                .await?;
        }

        Ok(())
    })
    .await?;

    Ok(Redirect::back())
}

pub async fn check() -> laravel::Result<Redirect> {
    catalog::check_all().await?;

    Ok(Redirect::back())
}

/// Opens the model to people or closes it. What the service itself works with stays open.
pub async fn open(Params(id): Params<i64>, Valid(form): Valid<OpenForm>) -> laravel::Result<Redirect> {
    let change = if form.open {
        db::query!(
            "UPDATE ai_models SET featured = true,
               is_default = is_default OR (kind = 'chat' AND NOT EXISTS (SELECT 1 FROM ai_models WHERE is_default AND deleted_at IS NULL))
             WHERE id = {id} AND deleted_at IS NULL"
        )
    } else {
        db::query!(
            "UPDATE ai_models SET featured = false WHERE id = {id} AND NOT is_default AND deleted_at IS NULL
               AND kind NOT IN ('transcription', 'embedding')
               AND NOT EXISTS (SELECT 1 FROM model_roles r WHERE ai_models.id IN (r.model_id, r.spare_id))"
        )
    };
    if turn::write(async |_| change.update().await).await? == 0 {
        invalid!(open => "The model is in use or already removed.");
    }

    Ok(Redirect::back())
}

pub async fn destroy_model(Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let now = now_ms();

    turn::write(async |_| {
        db::query!("UPDATE ai_models SET deleted_at = {now}, is_default = false WHERE id = {id}")
            .update()
            .await?;

        leave_roles().await
    })
    .await?;

    Ok(Redirect::back())
}
