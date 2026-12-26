use laravel::prelude::*;
use laravel::{db, lang};

use crate::actions::notices::{self, Kind, Notice};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

#[laravel::input]
#[validate(authenticated)]
pub struct Wish {
    #[validate(between(1_000_000_000, 10_000_000_000_000))]
    limit_nano: i64,
    #[validate(max_length(300))]
    note: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Decision {
    granted: bool,
}

fn reference(id: i64) -> String {
    format!("limit:{id}")
}

/// A person asks those who manage the workspace for a larger monthly limit.
pub async fn store(user: Authenticated<User>, Valid(form): Valid<Wish>) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let (user_id, workspace_id, now) = (user.id, seat.workspace_id, now_ms());
    let (limit_nano, note) = (form.limit_nano, form.note.unwrap_or_default());
    laravel::abort_if(seat.month_limit_nano.is_none(), 422)?;

    let known = db::query!(
        "SELECT id FROM limit_requests WHERE workspace_id = {workspace_id} AND user_id = {user_id} AND status = 'open'"
    )
    .scalar::<i64>()
    .await?;
    if known.is_some() {
        laravel::abort!(409, "{}", lang::get!("You have already asked. Wait for the answer."));
    }
    let id = db::query!(
        "INSERT INTO limit_requests (workspace_id, user_id, limit_nano, note, status, created_at)
         VALUES ({workspace_id}, {user_id}, {limit_nano}, {note}, 'open', {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    let managers: Vec<i64> = db::query!(
        "SELECT user_id FROM members WHERE workspace_id = {workspace_id} AND role <> 'member' AND disabled_at IS NULL
           AND user_id <> {user_id}"
    )
    .select()
    .await?
    .iter()
    .map(|row| row.try_get("user_id"))
    .collect::<Result<_, _>>()?;
    let sum = limit_nano / 1_000_000_000;
    for manager in managers {
        notices::tell(Notice {
            workspace_id,
            user_id: manager,
            kind: Kind::Money,
            title: &lang::get!(
                ":name asks to raise the monthly limit to $:sum",
                name = user.name,
                sum = sum
            ),
            body: &note,
            link: "/team",
            reference: Some(reference(id)),
            needs: true,
        })
        .await?;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn update(
    user: Authenticated<User>,
    Params(id): Params<i64>,
    Valid(form): Valid<Decision>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::manager(&user).await?;
    let (workspace_id, now) = (seat.workspace_id, now_ms());
    let row = db::query!(
        "SELECT user_id, limit_nano FROM limit_requests WHERE id = {id} AND workspace_id = {workspace_id} AND status = 'open'"
    )
    .select_one()
    .await?
    .or_abort(404)?;
    let (asker, limit_nano): (i64, i64) = (row.try_get("user_id")?, row.try_get("limit_nano")?);
    laravel::abort_if(asker == user.id, 403)?;
    let status = if form.granted { "granted" } else { "refused" };

    db::transaction(async |_| {
        db::query!("UPDATE limit_requests SET status = {status}, closed_at = {now} WHERE id = {id}")
            .update()
            .await?;
        if form.granted {
            db::query!(
                "UPDATE members SET month_limit_nano = {limit_nano} WHERE workspace_id = {workspace_id} AND user_id = {asker}"
            )
            .update()
            .await?;
        }

        Ok(())
    })
    .await?;
    notices::done(&reference(id)).await?;
    let title = if form.granted {
        lang::get!("Your monthly limit is raised")
    } else {
        lang::get!("Your monthly limit stays the same")
    };
    notices::tell(Notice {
        workspace_id,
        user_id: asker,
        kind: Kind::Money,
        title: &title,
        body: "",
        link: "/usage",
        reference: None,
        needs: false,
    })
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
