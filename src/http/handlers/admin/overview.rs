use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::{exports, reports, stats};

#[laravel::query]
pub struct Month {
    /// Like 2026-12.
    #[default]
    pub month: String,
}

pub async fn index() -> laravel::Result<Page> {
    Ok(inertia::render(
        "Admin/Overview",
        props! { overview => stats::overview().await?, costs => reports::costs(None, "").await? },
    ))
}

pub async fn spending(Query(query): Query<Month>) -> laravel::Result<Page> {
    let report = reports::month(None, None, &query.month).await?;

    let costs = reports::costs(None, &query.month).await?;
    Ok(inertia::render("Admin/Spending", props! { report, costs }))
}

pub async fn download(Query(query): Query<Month>) -> laravel::Result<Response> {
    let csv = reports::csv(None, &query.month).await?;

    Ok(exports::attachment(
        csv.into_bytes(),
        &format!("service {}", query.month),
        "csv",
    ))
}
