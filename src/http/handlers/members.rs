use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, lang};
use serde::Serialize;

use crate::models::{Role, Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

#[derive(Serialize, db::FromRow)]
struct Member {
    id: i64,
    name: String,
    email: String,
    role: Role,
}

#[derive(Serialize, db::FromRow)]
struct Invitation {
    id: i64,
    email: String,
    role: Role,
    expires_at: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct MemberForm {
    role: Role,
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::manager(&user).await?;
    let (workspace_id, now) = (seat.workspace_id, now_ms());

    let members: Vec<Member> = db::query!(
        "SELECT u.id, u.name, u.email, m.role
         FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = {workspace_id} AND m.disabled_at IS NULL ORDER BY m.created_at, u.id"
    )
    .select_as()
    .await?;
    let invitations: Vec<Invitation> = db::query!(
        "SELECT id, email, role, expires_at FROM invitations
         WHERE workspace_id = {workspace_id} AND closed_at IS NULL AND expires_at > {now} ORDER BY id DESC"
    )
    .select_as()
    .await?;

    Ok(inertia::render("Team", props! { members, invitations, seat }))
}

async fn role_of(workspace_id: i64, user_id: i64) -> laravel::Result<Role> {
    db::query!(
        "SELECT role FROM members WHERE workspace_id = {workspace_id} AND user_id = {user_id} AND disabled_at IS NULL"
    )
    .scalar::<Role>()
    .await?
    .or_abort(404)
}

pub fn check_authority(manager: &Seat, target: Role) -> laravel::Result<()> {
    if target != Role::Member && manager.role != Role::Owner {
        laravel::abort!(403, "{}", lang::get!("Only the owner manages admins."));
    }

    Ok(())
}

pub async fn update(
    user: Authenticated<User>,
    Params(id): Params<i64>,
    Valid(form): Valid<MemberForm>,
) -> laravel::Result<Redirect> {
    let seat = Seat::manager(&user).await?;
    let (workspace_id, role) = (seat.workspace_id, form.role);
    let current = role_of(workspace_id, id).await?;

    check_authority(&seat, current)?;
    check_authority(&seat, role)?;
    if (current == Role::Owner) != (role == Role::Owner) {
        invalid!(role => "A workspace has one owner, who cannot be changed or removed.");
    }

    db::query!("UPDATE members SET role = {role} WHERE workspace_id = {workspace_id} AND user_id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn destroy(user: Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    let seat = Seat::manager(&user).await?;
    let (workspace_id, now) = (seat.workspace_id, now_ms());
    let current = role_of(workspace_id, id).await?;

    check_authority(&seat, current)?;
    laravel::abort_if(current == Role::Owner, 422)?;

    turn::write(async |_| {
        db::query!("UPDATE members SET disabled_at = {now} WHERE workspace_id = {workspace_id} AND user_id = {id}")
            .update()
            .await?;
        db::query!(
            "DELETE FROM chat_members WHERE user_id = {id}
               AND chat_id IN (SELECT id FROM chats WHERE workspace_id = {workspace_id})"
        )
        .delete()
        .await?;

        Ok(())
    })
    .await?;

    Ok(Redirect::back())
}
