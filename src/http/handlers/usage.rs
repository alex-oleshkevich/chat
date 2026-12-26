use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{exports, reports};
use crate::models::{Seat, User};

#[laravel::query]
pub struct Month {
    /// Like 2026-12.
    #[default]
    pub month: String,
}

pub async fn index(user: Authenticated<User>, Query(query): Query<Month>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;
    let report = reports::month(Some(seat.workspace_id), Some(user.id), &query.month).await?;

    Ok(inertia::render("Usage", props! { report }))
}

pub async fn workspace(user: Authenticated<User>, Query(query): Query<Month>) -> laravel::Result<Page> {
    let seat = Seat::manager(&user).await?;
    let report = reports::month(Some(seat.workspace_id), None, &query.month).await?;

    Ok(inertia::render(
        "Workspace/Spending",
        props! { report, limit_nano => seat.workspace_limit_nano },
    ))
}

pub async fn download(user: Authenticated<User>, Query(query): Query<Month>) -> laravel::Result<Response> {
    let seat = Seat::manager(&user).await?;
    let csv = reports::csv(Some(seat.workspace_id), &query.month).await?;

    Ok(exports::attachment(
        csv.into_bytes(),
        &format!("spending {}", query.month),
        "csv",
    ))
}
