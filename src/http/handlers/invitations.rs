use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, lang, mail, url};

use crate::http::handlers::{chats, members};
use crate::mail::Invited;
use crate::models::{Role, Seat, User};
use crate::support::clock::{DAY_MS, now_ms};

#[laravel::input]
#[validate(authenticated)]
pub struct Invite {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: String,
    role: Role,
}

#[derive(db::FromRow)]
struct OpenInvitation {
    workspace_id: i64,
    workspace_name: String,
    email: String,
    role: Role,
}

pub async fn store(user: Authenticated<User>, Valid(form): Valid<Invite>) -> laravel::Result<Redirect> {
    let seat = Seat::manager(&user).await?;
    let Invite { email, role } = &form;
    let (workspace_id, user_id, now) = (seat.workspace_id, user.id, now_ms());

    laravel::abort_if(*role == Role::Owner, 422)?;
    members::check_authority(&seat, *role)?;
    if user.email_verified_at.is_none() {
        invalid!(email => "Confirm your own email first.");
    }

    let member = db::query!(
        "SELECT u.id FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = {workspace_id} AND u.email = {email} AND m.disabled_at IS NULL"
    )
    .scalar::<i64>()
    .await?;
    if member.is_some() {
        invalid!(email => "This person is already here.");
    }

    let replaced = db::query!(
        "SELECT role FROM invitations WHERE workspace_id = {workspace_id} AND email = {email} AND closed_at IS NULL"
    )
    .scalar::<Role>()
    .await?;
    if let Some(role) = replaced {
        members::check_authority(&seat, role)?;
    }

    let expires_at = now + 7 * DAY_MS;
    let id = db::transaction(async |_| {
        db::query!(
            "UPDATE invitations SET closed_at = {now} WHERE workspace_id = {workspace_id} AND email = {email} AND closed_at IS NULL"
        )
        .update()
        .await?;

        db::query!(
            "INSERT INTO invitations (workspace_id, email, role, invited_by, created_at, expires_at)
             VALUES ({workspace_id}, {email}, {role}, {user_id}, {now}, {expires_at}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)
    })
    .await?;

    let link = url::temporary_signed_route(show, 7.days(), id)?;
    let letter = Invited {
        workspace: seat.workspace_name,
        inviter: user.name.clone(),
        url: link.to_string(),
    };
    mail::to(email.as_str()).queue(letter).await?;
    inertia::flash("invite_link", link.to_string())?;

    Ok(Redirect::back())
}

pub async fn destroy(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let seat = Seat::manager(&user).await?;
    let (workspace_id, now) = (seat.workspace_id, now_ms());
    let role = db::query!(
        "SELECT role FROM invitations WHERE id = {id} AND workspace_id = {workspace_id} AND closed_at IS NULL"
    )
    .scalar::<Role>()
    .await?
    .or_abort(404)?;
    members::check_authority(&seat, role)?;

    db::query!("UPDATE invitations SET closed_at = {now} WHERE id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}

async fn find_open(id: i64) -> laravel::Result<Option<OpenInvitation>> {
    let now = now_ms();

    db::query!(
        "SELECT i.workspace_id, w.name AS workspace_name, i.email, i.role FROM invitations i
         JOIN workspaces w ON w.id = i.workspace_id WHERE i.id = {id} AND i.closed_at IS NULL AND i.expires_at > {now}"
    )
    .select_one_as()
    .await
}

pub async fn show(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Page> {
    let invitation = find_open(id).await?;
    let state = match &invitation {
        None => "closed",
        Some(invitation) if invitation.email != user.email => "other_email",
        Some(_) if user.email_verified_at.is_none() => "unverified",
        Some(_) => "open",
    };

    Ok(inertia::render(
        "Invitation",
        props! { state, workspace => invitation.map(|open| open.workspace_name) },
    ))
}

pub async fn accept(
    Authenticated(mut user): Authenticated<User>,
    Params(id): Params<i64>,
) -> laravel::Result<Redirect> {
    let OpenInvitation {
        workspace_id,
        workspace_name,
        email,
        role,
    } = find_open(id).await?.or_abort(404)?;
    // The link is also shown to the inviter, so having it does not prove whose mailbox this is.
    laravel::abort_unless(email == user.email && user.email_verified_at.is_some(), 403)?;
    let (user_id, now) = (user.id, now_ms());

    db::transaction(async |_| {
        db::query!("UPDATE invitations SET closed_at = {now} WHERE id = {id}").update().await?;
        db::query!(
            "INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ({workspace_id}, {user_id}, {role}, {now})
             ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = excluded.role, disabled_at = NULL
             WHERE members.disabled_at IS NOT NULL"
        )
        .insert()
        .await?;
        update!(user { workspace_id }).await?;

        Ok(())
    })
    .await?;
    inertia::flash(
        "toast",
        lang::get!("You are in :workspace now.", workspace = workspace_name),
    )?;

    Ok(redirect!(chats::create))
}
