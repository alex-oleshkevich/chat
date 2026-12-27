use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::notices::Wishes;
use crate::actions::push;
use crate::config::mailbox::Mailbox;
use crate::models::User;
use crate::support::clock::now_ms;

#[derive(Serialize, db::FromRow)]
pub struct Item {
    id: i64,
    kind: String,
    title: String,
    body: String,
    link: String,
    reference: Option<String>,
    needs: bool,
    is_new: bool,
    created_at: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct WishesForm {
    ask: bool,
    #[serde(rename = "loop")]
    loops: bool,
    money: bool,
    team: bool,
    show_text: bool,
    #[validate(max_length(5))]
    quiet_from: Option<String>,
    #[validate(max_length(5))]
    quiet_to: Option<String>,
    #[validate(max_length(64))]
    timezone: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Device {
    #[validate(required, max_length(1000))]
    endpoint: String,
    #[validate(required, max_length(200))]
    p256dh: String,
    #[validate(required, max_length(100))]
    auth: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct GoneDevice {
    #[validate(required, max_length(1000))]
    endpoint: String,
}

pub async fn items(user_id: i64) -> laravel::Result<Vec<Item>> {
    db::query!(
        "SELECT id, kind, title, body, link, ref AS reference, needs = 1 AND done_at IS NULL AS needs, read_at IS NULL AS is_new,
           created_at
         FROM notices WHERE user_id = {user_id} ORDER BY (needs = 1 AND done_at IS NULL) DESC, created_at DESC LIMIT 100"
    )
    .select_as()
    .await
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    let user_id = user.id;
    let items = items(user_id).await?;
    let mailbox = Mailbox::current();
    let key = db::query!("SELECT mail_key FROM users WHERE id = {user_id} AND mail_key IS NOT NULL")
        .scalar::<String>()
        .await?;

    Ok(inertia::render(
        "Inbox",
        props! { items, takes_mail => mailbox.is_open(), address => key.map(|key| mailbox.address(&key)) },
    ))
}

pub async fn edit_wishes(user: Authenticated<User>) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Settings/Notifications",
        props! { wishes => Wishes::of(user.id).await?, push_key => push::public_key().await? },
    ))
}

/// Opening the inbox reads everything; what needs a decision stays until it is made.
pub async fn read(user: Authenticated<User>) -> laravel::Result<StatusCode> {
    let (user_id, now) = (user.id, now_ms());

    db::query!("UPDATE notices SET read_at = {now} WHERE user_id = {user_id} AND read_at IS NULL")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn close(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<StatusCode> {
    let (user_id, now) = (user.id, now_ms());

    db::query!(
        "UPDATE notices SET done_at = {now}, read_at = coalesce(read_at, {now}) WHERE id = {id} AND user_id = {user_id}"
    )
    .update()
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn update_wishes(user: Authenticated<User>, Valid(form): Valid<WishesForm>) -> laravel::Result<StatusCode> {
    let user_id = user.id;
    let WishesForm {
        ask,
        loops,
        money,
        team,
        show_text,
        quiet_from,
        quiet_to,
        timezone,
    } = form;
    laravel::now().in_tz(&timezone).ok().or_abort(422)?;
    let wishes = serde_json::to_string(&Wishes {
        ask,
        loops,
        money,
        team,
        show_text,
        quiet_from: quiet_from.unwrap_or_default(),
        quiet_to: quiet_to.unwrap_or_default(),
        timezone,
    })?;

    db::query!("UPDATE users SET notify = {wishes} WHERE id = {user_id}")
        .update()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn store_device(user: Authenticated<User>, Valid(device): Valid<Device>) -> laravel::Result<StatusCode> {
    laravel::abort_unless(push::is_known(&device.endpoint), 422)?;
    push::check(&device.p256dh, &device.auth)?;
    let (user_id, now) = (user.id, now_ms());

    db::query!(
        "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at)
         VALUES ({user_id}, {device.endpoint}, {device.p256dh}, {device.auth}, {now})
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth"
    )
    .insert()
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy_device(
    user: Authenticated<User>,
    Valid(device): Valid<GoneDevice>,
) -> laravel::Result<StatusCode> {
    let user_id = user.id;

    db::query!("DELETE FROM push_subscriptions WHERE user_id = {user_id} AND endpoint = {device.endpoint}")
        .delete()
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn try_out(user: Authenticated<User>) -> laravel::Result<StatusCode> {
    let message = push::Message {
        title: laravel::config().app.name.clone(),
        body: laravel::lang::get!("Notifications work.").to_string(),
        link: "/inbox".to_owned(),
    };
    push::send(user.id, &message).await?;

    Ok(StatusCode::NO_CONTENT)
}
