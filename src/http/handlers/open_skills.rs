use laravel::auth::Auth;
use laravel::inertia::{self, props};
use laravel::prelude::*;
use serde_json::json;

use crate::actions::skill_links;
use crate::config::company::Company;
use crate::models::{Seat, User};
use crate::support::hidden;

#[laravel::input]
#[validate(authenticated)]
pub struct Taking {
    /// The version the person has read.
    number: i64,
}

pub async fn show(auth: Auth<User>, Params(token): Params<String>) -> laravel::Result<Response> {
    let found = skill_links::find(&token).await?;
    let user = auth.user().await?;
    if !found.is_open_to(user.as_ref()).await? {
        if user.is_none() {
            return Ok(Redirect::to(format!("/k/{token}/enter")).into_response());
        }

        return Ok(inertia::render(
            "OpenSkill",
            props! { skill => None::<()>, title => None::<()>, contact => "" },
        )
        .into_response());
    }

    let title = hidden::pieces(&found.title);
    let name: String = title
        .iter()
        .filter(|piece| piece.hidden == 0)
        .map(|piece| piece.text.as_str())
        .collect();
    let asks: Vec<_> = found
        .fields
        .iter()
        .map(|field| match field.options.is_empty() {
            true => hidden::pieces(&field.label),
            false => hidden::pieces(&format!("{}: {}", field.label, field.options.join(", "))),
        })
        .collect();
    let skill = json!({
        "token": token,
        "number": found.number,
        "title": title,
        "about": hidden::pieces(&found.about),
        "instructions": hidden::pieces(&found.instructions),
        "asks": asks,
    });

    Ok(inertia::render(
        "OpenSkill",
        props! { skill, title => name, contact => Company::current().email },
    )
    .into_response())
}

/// A guest passes the sign-in page on the way and comes back to the skill.
pub async fn enter(_: Authenticated<User>, Params(token): Params<String>) -> Redirect {
    Redirect::to(format!("/k/{token}"))
}

pub async fn store(
    user: Authenticated<User>,
    Params(token): Params<String>,
    Valid(form): Valid<Taking>,
) -> laravel::Result<Redirect> {
    let seat = Seat::of(&user).await?;
    let found = skill_links::find(&token).await?;
    laravel::abort_unless(found.is_open_to(Some(&user)).await?, 403)?;
    if found.number != form.number {
        return Ok(Redirect::to(format!("/k/{token}")).with(
            "status",
            laravel::lang::get!("The skill has just changed. Read it once more."),
        ));
    }
    let uid = found.take(&user, &seat).await?;

    Ok(Redirect::to(format!("/?skill={uid}")))
}
