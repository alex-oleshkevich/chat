use laravel::prelude::*;
use laravel::{db, lang};

use crate::actions::artifacts;
use crate::actions::notices::{self, Kind, Notice};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const MOST: i64 = 200;

#[laravel::input]
#[validate(authenticated)]
pub struct NewComment {
    #[validate(required, max_length(1000))]
    text: String,
    /// The path to the element in the page.
    #[validate(required, max_length(1000), regex(r"\Abody(>:nth-child\([0-9]{1,5}\))*\z"))]
    place: String,
}

pub async fn store(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<NewComment>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let artifact = artifacts::find(&user, &seat, &uid, None).await?;
    let text = form.text.trim().replace('\0', "");
    let (id, user_id, now) = (artifact.id, user.id, now_ms());

    let added = turn::write(async |_| {
        Ok(db::query!(
            "INSERT INTO artifact_comments (artifact_id, user_id, place, text, created_at)
             SELECT {id}, {user_id}, {form.place}, {text}, {now}
             WHERE (SELECT count(*) FROM artifact_comments WHERE artifact_id = {id}) < {MOST}"
        )
        .insert()
        .await?
        .rows_affected())
    })
    .await?;
    if added == 0 {
        laravel::abort!(
            422,
            "{}",
            lang::get!("There are too many comments here. Close some first.")
        );
    }

    if !artifact.mine {
        let owner = db::query!("SELECT user_id FROM artifacts WHERE id = {id}")
            .scalar::<i64>()
            .await?
            .or_abort(404)?;
        notices::tell(Notice {
            workspace_id: artifact.workspace_id,
            user_id: owner,
            kind: Kind::Team,
            title: &lang::get!(
                ":name left a comment on “:title”",
                name = user.name,
                title = artifact.title
            ),
            body: &text,
            link: &format!("/a/{uid}"),
            reference: None,
            needs: false,
        })
        .await?;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(
    user: Authenticated<User>,
    Params((uid, id)): Params<(String, i64)>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let artifact = artifacts::find(&user, &seat, &uid, None).await?;
    let (artifact_id, user_id, mine) = (artifact.id, user.id, artifact.mine);

    let changed = db::query!(
        "DELETE FROM artifact_comments WHERE id = {id} AND artifact_id = {artifact_id} AND ({mine} OR user_id = {user_id})"
    )
    .delete()
    .await?;
    laravel::abort_if(changed == 0, 404)?;

    Ok(StatusCode::NO_CONTENT)
}
