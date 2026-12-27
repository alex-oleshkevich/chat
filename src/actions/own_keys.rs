use laravel::prelude::*;
use laravel::{crypt, db};
use serde::Serialize;

use crate::actions::budgets::month_start_ms;
use crate::actions::catalog;
use crate::models::{AiModel, ProviderKind};
use crate::support::clock::now_ms;

pub const KINDS: [ProviderKind; 5] = [
    ProviderKind::Openrouter,
    ProviderKind::Openai,
    ProviderKind::Anthropic,
    ProviderKind::Deepseek,
    ProviderKind::Xai,
];

#[derive(Debug, Serialize, db::FromRow)]
pub struct OwnKey {
    pub kind: ProviderKind,
    pub key_hint: String,
    pub problem: Option<String>,
}

#[derive(db::FromRow)]
struct Sealed {
    kind: ProviderKind,
    key_cipher: String,
}

pub async fn all(user_id: i64) -> laravel::Result<Vec<OwnKey>> {
    db::query!("SELECT kind, key_hint, problem FROM own_keys WHERE user_id = {user_id}")
        .select_as()
        .await
}

pub async fn any(user_id: i64) -> laravel::Result<bool> {
    let found = db::query!("SELECT 1 FROM own_keys WHERE user_id = {user_id} LIMIT 1")
        .scalar::<i64>()
        .await?;

    Ok(found.is_some())
}

pub async fn store(user_id: i64, kind: ProviderKind, raw: &str) -> laravel::Result<()> {
    laravel::abort_unless(KINDS.contains(&kind), 422)?;
    let base_url = catalog::clean_url(kind, None)?;
    let key = catalog::clean_key(kind, Some(raw))?.or_abort(422)?;
    catalog::fetch(kind, &base_url, Some(&key)).await?;

    let (sealed, hint, now) = (crypt::encrypt_string(&key)?, catalog::hint(&key), now_ms());
    db::query!(
        "INSERT INTO own_keys (user_id, kind, key_cipher, key_hint, created_at)
         VALUES ({user_id}, {kind}, {sealed}, {hint}, {now})
         ON CONFLICT (user_id, kind) DO UPDATE SET key_cipher = excluded.key_cipher, key_hint = excluded.key_hint, problem = NULL"
    )
    .insert()
    .await?;

    Ok(())
}

/// Own keys may be switched off for everybody. The saved ones then wait, hidden and unused.
pub async fn open() -> laravel::Result<bool> {
    Ok(db::query!("SELECT own_keys_open FROM platform")
        .scalar::<bool>()
        .await?
        .unwrap_or(false))
}

/// The same model, asked with the person's own key when they have one for it.
pub async fn prefer(user_id: i64, model: AiModel) -> laravel::Result<AiModel> {
    if open().await? {
        on_key(user_id, model).await
    } else {
        Ok(model)
    }
}

/// Asks with the own key even when they are switched off: work that began on it can only be finished on it.
pub async fn on_key(user_id: i64, model: AiModel) -> laravel::Result<AiModel> {
    let keys: Vec<Sealed> = db::query!("SELECT kind, key_cipher FROM own_keys WHERE user_id = {user_id}")
        .select_as()
        .await?;

    Ok(choose(model, keys))
}

fn choose(model: AiModel, keys: Vec<Sealed>) -> AiModel {
    let mut fitting: Vec<_> = keys
        .into_iter()
        .filter_map(|key| Some((address(model.kind, &model.slug, key.kind)?, key)))
        .collect();
    // A key of the maker goes before a key of the reseller.
    fitting.sort_by_key(|(_, key)| key.kind == ProviderKind::Openrouter);

    match fitting.into_iter().next() {
        Some((slug, key)) => AiModel {
            slug,
            kind: key.kind,
            provider_name: key.kind.label().to_owned(),
            base_url: key.kind.default_url().unwrap_or_default().to_owned(),
            key_cipher: Some(key.key_cipher),
            on_own_key: true,
            ..model
        },
        None => model,
    }
}

/// How the owner of a key calls the model, if they have it.
fn address(seller: ProviderKind, slug: &str, kind: ProviderKind) -> Option<String> {
    if seller == kind {
        return Some(slug.to_owned());
    }
    if seller != ProviderKind::Openrouter || slug.contains(':') {
        return None;
    }
    let slug = slug.strip_prefix(kind.family()?)?;

    Some(if kind == ProviderKind::Anthropic {
        slug.replace('.', "-")
    } else {
        slug.to_owned()
    })
}

pub async fn month_cost(user_id: i64) -> laravel::Result<i64> {
    let start = month_start_ms();

    Ok(db::query!(
        "SELECT coalesce(sum(nano), 0) FROM spending WHERE user_id = {user_id} AND funding = 'own_key' AND created_at >= {start}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_opens_only_the_models_of_its_maker() {
        let ask = |slug, kind| address(ProviderKind::Openrouter, slug, kind);

        assert_eq!(
            ask("anthropic/claude-sonnet-5.6", ProviderKind::Anthropic).as_deref(),
            Some("claude-sonnet-5-6")
        );
        assert_eq!(ask("openai/gpt-5.5", ProviderKind::Openai).as_deref(), Some("gpt-5.5"));
        assert_eq!(ask("openai/gpt-5.5", ProviderKind::Anthropic), None);
        assert_eq!(ask("openai/gpt-5.5:free", ProviderKind::Openai), None);
        assert_eq!(address(ProviderKind::Openai, "gpt-5.5", ProviderKind::Openrouter), None);
    }
}
