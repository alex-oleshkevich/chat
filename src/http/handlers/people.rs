use laravel::container::Inject;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::{db, lang, str, url};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::chats::{self, Chat};
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::queue;
use crate::models::{Seat, User};
use crate::support::clock::{DAY_MS, now_ms};
use crate::support::live::Live;
use crate::support::turn;

const INVITE_DAYS: i64 = 14;

#[derive(Serialize, db::FromRow)]
struct Someone {
    id: i64,
    name: String,
    email: String,
    role: String,
    /// Works in the workspace of the chat.
    colleague: bool,
}

#[derive(Serialize, db::FromRow)]
struct Invite {
    id: i64,
    email: String,
    role: String,
    token: String,
}

#[derive(Serialize, db::FromRow)]
struct Link {
    token: String,
    live: bool,
    with_files: bool,
    expires_at: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Invitation {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: String,
    #[validate(one_of(["writer", "reader"]))]
    role: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RoleForm {
    #[validate(one_of(["writer", "reader"]))]
    role: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct LinkForm {
    #[validate(one_of(["closed", "copy", "live"]))]
    mode: String,
    with_files: bool,
    #[validate(between(1, 365))]
    days: i64,
}

async fn described(chat: &Chat) -> laravel::Result<Value> {
    let (chat_id, workspace_id) = (chat.id, chat.workspace_id);
    let people: Vec<Someone> = db::query!(
        "SELECT u.id, u.name, u.email, a.role,
           EXISTS (SELECT 1 FROM members m WHERE m.workspace_id = {workspace_id} AND m.user_id = u.id AND m.disabled_at IS NULL) AS colleague
         FROM chat_access a JOIN users u ON u.id = a.user_id WHERE a.chat_id = {chat_id} ORDER BY a.role = 'owner' DESC, u.name"
    )
    .select_as()
    .await?;
    let owner = chat.role == "owner";
    let (invites, link, colleagues): (Vec<Invite>, Option<Link>, Vec<Someone>) = if owner {
        (
            db::query!("SELECT id, email, role, token FROM chat_invites WHERE chat_id = {chat_id} ORDER BY id")
                .select_as()
                .await?,
            db::query!("SELECT token, live, with_files, expires_at FROM chat_links WHERE chat_id = {chat_id}")
                .select_one_as()
                .await?,
            db::query!(
                "SELECT u.id, u.name, u.email, m.role, true AS colleague FROM members m JOIN users u ON u.id = m.user_id
                 WHERE m.workspace_id = {workspace_id} AND m.disabled_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM chat_access a WHERE a.chat_id = {chat_id} AND a.user_id = u.id)
                 ORDER BY u.name LIMIT 100"
            )
            .select_as()
            .await?,
        )
    } else {
        (Vec::new(), None, Vec::new())
    };
    let invites = invites
        .into_iter()
        .map(|invite| {
            let link = url::route(show, invite.token)?.to_string();

            Ok(json!({ "id": invite.id, "email": invite.email, "role": invite.role, "link": link }))
        })
        .collect::<laravel::Result<Vec<_>>>()?;

    Ok(json!({ "people": people, "invites": invites, "link": link, "colleagues": colleagues }))
}

pub async fn index(user: Authenticated<User>, Params(uid): Params<String>) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;

    Ok(Json(described(&chats::find(&user, &seat, &uid).await?).await?))
}

/// It would go away from the people it was shared with.
fn refuse_temporary(chat: &Chat) -> laravel::Result<()> {
    if chat.temporary {
        laravel::abort!(422, "{}", lang::get!("Keep this chat first, then share it."));
    }

    Ok(())
}

async fn join(chat_id: i64, user_id: i64, role: &str) -> laravel::Result<()> {
    let now = now_ms();
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({chat_id}, {user_id}, {role}, {now})
         ON CONFLICT (chat_id, user_id) DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

/// Colleagues come in at once. Anyone else gets a link, because an address alone does not prove who opens it.
pub async fn store(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    live: Inject<Live>,
    Valid(form): Valid<Invitation>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    let Invitation { email, role } = &form;
    let (chat_id, workspace_id, now, token) = (chat.id, chat.workspace_id, now_ms(), str::random(40));
    laravel::abort_if(*email == user.email, 422)?;
    refuse_temporary(&chat)?;

    let colleague = db::query!(
        "SELECT u.id FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = {workspace_id} AND m.disabled_at IS NULL AND u.email = {email}"
    )
    .scalar::<i64>()
    .await?;
    if let Some(person) = colleague {
        join(chat_id, person, role).await?;
        live.wake(chat_id);
        notices::tell(Notice {
            workspace_id,
            user_id: person,
            kind: Kind::Team,
            title: &lang::get!(
                ":name shares the chat “:title” with you",
                name = user.name,
                title = chat.title
            ),
            body: "",
            link: &format!("/c/{uid}"),
            reference: Some(format!("chat:{chat_id}")),
            needs: false,
        })
        .await?;
    } else {
        db::query!(
            "INSERT INTO chat_invites (chat_id, email, role, token, created_at) VALUES ({chat_id}, {email}, {role}, {token}, {now})
             ON CONFLICT (chat_id, email) DO UPDATE
               SET role = excluded.role, token = excluded.token, created_at = excluded.created_at"
        )
        .insert()
        .await?;
    }

    Ok(Json(described(&chat).await?))
}

pub async fn update(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    Valid(form): Valid<RoleForm>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    let chat_id = chat.id;
    db::query!("UPDATE chat_members SET role = {form.role} WHERE chat_id = {chat_id} AND user_id = {id}")
        .update()
        .await?;

    Ok(Json(described(&chat).await?))
}

/// The owner removes a person, or a person leaves.
pub async fn destroy(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
    live: Inject<Live>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    laravel::abort_unless(chat.role == "owner" || id == user.id, 403)?;
    let chat_id = chat.id;
    db::query!("DELETE FROM chat_members WHERE chat_id = {chat_id} AND user_id = {id}")
        .delete()
        .await?;
    queue::clear(chat_id, id).await?;
    live.wake(chat_id);

    Ok(Json(described(&chat).await?))
}

pub async fn destroy_invite(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    let chat_id = chat.id;
    db::query!("DELETE FROM chat_invites WHERE id = {id} AND chat_id = {chat_id}")
        .delete()
        .await?;

    Ok(Json(described(&chat).await?))
}

pub async fn update_link(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<LinkForm>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::own(&user, &seat, &uid).await?;
    let (chat_id, head_id, now) = (chat.id, chat.head_id, now_ms());
    let (live, expires_at, token) = (form.mode == "live", now + form.days * DAY_MS, str::random(32));

    refuse_temporary(&chat)?;
    if form.mode == "closed" {
        db::query!("DELETE FROM chat_links WHERE chat_id = {chat_id}")
            .delete()
            .await?;
    } else {
        // A copy stays as it was when the link was made; making it again is how a person renews it.
        db::query!(
            "INSERT INTO chat_links (chat_id, token, live, message_id, with_files, expires_at, created_at)
             VALUES ({chat_id}, {token}, {live}, {head_id}, {form.with_files}, {expires_at}, {now})
             ON CONFLICT (chat_id) DO UPDATE SET live = excluded.live, message_id = excluded.message_id,
               with_files = excluded.with_files, expires_at = excluded.expires_at"
        )
        .insert()
        .await?;
    }

    Ok(Json(described(&chat).await?))
}

struct Open {
    chat_id: i64,
    uid: String,
    title: String,
    role: String,
    inviter: String,
}

async fn find_open(token: &str) -> laravel::Result<Option<Open>> {
    let since = now_ms() - INVITE_DAYS * DAY_MS;

    db::query!(
        "SELECT i.chat_id, c.uid, c.title, i.role, u.name AS inviter FROM chat_invites i JOIN chats c ON c.id = i.chat_id
         JOIN users u ON u.id = c.user_id
         JOIN members m ON m.workspace_id = c.workspace_id AND m.user_id = c.user_id AND m.disabled_at IS NULL
         WHERE i.token = {token} AND c.deleted_at IS NULL AND i.created_at > {since}"
    )
    .select_one()
    .await?
    .map(|row| {
        Ok(Open {
            chat_id: row.try_get("chat_id")?,
            uid: row.try_get("uid")?,
            title: row.try_get("title")?,
            role: row.try_get("role")?,
            inviter: row.try_get("inviter")?,
        })
    })
    .transpose()
}

pub async fn show(_: Authenticated<User>, Params(token): Params<String>) -> laravel::Result<Page> {
    let open = find_open(&token).await?;

    Ok(inertia::render(
        "ChatInvitation",
        props! {
            title => open.as_ref().map(|open| open.title.clone()),
            inviter => open.as_ref().map(|open| open.inviter.clone()),
            role => open.map(|open| open.role),
        },
    ))
}

/// The link works once: the first person who opens it takes the place.
pub async fn accept(user: Authenticated<User>, Params(token): Params<String>) -> laravel::Result<Redirect> {
    let open = find_open(&token).await?.or_abort(404)?;
    let user_id = user.id;
    // The owner comes to their own chat, and the link stays for the person it was made for.
    let seat = Seat::of(&user).await?;
    match chats::find(&user, &seat, &open.uid).await {
        Ok(chat) if chat.role == "owner" => return Ok(Redirect::to(format!("/c/{}", open.uid))),
        Err(error) if error.status() != StatusCode::NOT_FOUND => return Err(error),
        _ => {}
    }

    turn::write(async |_| {
        let taken = db::query!("DELETE FROM chat_invites WHERE token = {token}")
            .delete()
            .await?;
        laravel::abort_if(taken == 0, 404)?;

        join(open.chat_id, user_id, &open.role).await
    })
    .await?;

    Ok(Redirect::to(format!("/c/{}", open.uid)))
}

pub async fn typing(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    live: Inject<Live>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    live.typing(chats::find(&user, &seat, &uid).await?.id, user.id);

    Ok(StatusCode::NO_CONTENT)
}
