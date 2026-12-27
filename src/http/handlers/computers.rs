use crate::actions::computers;
use crate::models::User;
use laravel::prelude::*;
use laravel::{crypt, db};

#[laravel::input]
#[validate(anyone)]
pub struct Settings {
    enabled: bool,
    #[validate(max_length(4096))]
    token: Option<String>,
    #[validate(max_length(4096))]
    usage_token: Option<String>,
}

pub async fn update(Valid(form): Valid<Settings>) -> laravel::Result<Redirect> {
    let token = form.token.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let sealed = if let Some(token) = token {
        computers::check(token).await?;
        Some(crypt::encrypt_string(token)?)
    } else {
        if form.enabled {
            let saved = db::query!("SELECT sprites_token FROM platform WHERE sprites_token IS NOT NULL")
                .scalar::<String>()
                .await?
                .or_abort(422)?;
            computers::check(&crypt::decrypt_string(&saved)?).await?;
        }
        None
    };
    let usage = if let Some(key) = form.usage_token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        computers::check_usage(key).await?;
        Some(crypt::encrypt_string(key)?)
    } else {
        None
    };
    db::query!("UPDATE platform SET computers_enabled={form.enabled}, sprites_token=coalesce({sealed},sprites_token), sprites_usage_token=coalesce({usage},sprites_usage_token)")
        .update()
        .await?;
    Ok(Redirect::back())
}

#[laravel::input]
#[validate(anyone)]
pub struct Command {
    #[validate(min_length(1), max_length(8192))]
    command: String,
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<Command>) -> laravel::Result<Json<String>> {
    Ok(Json(computers::run(user.id, &form.command).await?))
}
