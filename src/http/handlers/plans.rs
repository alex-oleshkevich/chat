use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::ValidRequest;
use serde::Serialize;
use serde_json::json;

use crate::actions::payments::Checkout;
use crate::actions::plans::{self, Standing, percent};
use crate::actions::{own_keys, payments};
use crate::models::{AiModel, ProviderKind, User};
use crate::support::clock::now_ms;

#[derive(Serialize)]
struct Share {
    kind: String,
    percent: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlanChoice {
    plan_id: i64,
}

#[laravel::query]
pub struct Bought {
    plan: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct KeyForm {
    #[validate(min_length(1), max_length(400))]
    key: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StopForm {
    #[validate(min_value(0))]
    stop_nano: Option<i64>,
}

/// When the plan will be used up at this pace, if that is before it renews.
fn lasts_until(standing: &Standing, now: i64) -> Option<i64> {
    let until = standing.until?;
    let passed = i128::from((now - standing.since).max(1));
    let left = i128::from(standing.left_nano()) * passed / i128::from(standing.settled_nano.max(1));
    let end = i128::from(now) + left;

    (end < i128::from(until)).then(|| i64::try_from(end).unwrap_or(until))
}

async fn shares(user_id: i64, standing: &Standing) -> laravel::Result<Vec<Share>> {
    let since = standing.since;
    let rows = db::query!(
        "SELECT CASE WHEN kind = 'loop' THEN 'loops' WHEN kind IN ('image', 'video') THEN 'pictures'
             WHEN kind = 'text' THEN 'chats' ELSE 'other' END AS what, sum(cost_nano * markup_permille / 1000) AS nano
         FROM usage_calls WHERE user_id = {user_id} AND funding = 'platform_key' AND status = 'settled' AND created_at >= {since}
         GROUP BY what ORDER BY nano DESC"
    )
    .select()
    .await?;

    rows.iter()
        .map(|row| {
            Ok(Share {
                kind: row.try_get("what")?,
                percent: percent(row.try_get("nano")?, standing.inside_nano),
            })
        })
        .filter(|share: &laravel::Result<Share>| share.as_ref().map_or(true, |share| share.percent > 0))
        .collect()
}

pub async fn show(user: Authenticated<User>) -> laravel::Result<Page> {
    let standing = plans::standing(user.id).await?;
    let hours = crate::actions::computers::hours(&standing);
    let enabled = hours > 0
        && db::query!("SELECT computers_enabled FROM platform")
            .scalar::<bool>()
            .await?
            .unwrap_or(false);
    let shares = shares(user.id, &standing).await?;
    let subscription = standing.paid();
    let gateway = subscription.and_then(plans::Subscription::gateway);

    Ok(inertia::render(
        "Settings/Plan",
        props! {
            plan => standing.plan.as_ref().map(|plan| json!({ "id": plan.id, "name": plan.name, "price_cents": payments::priced_here(subscription).then_some(plan.price_cents), "computer_hours":if enabled {hours} else {0} })),
            paid_by => gateway.map(payments::Gateway::name),
            can => subscription.and_then(payments::abilities),
            lapsed => standing.lapsed().is_some(),
            unpaid => subscription.is_some_and(|subscription| subscription.state == "past_due"),
            ends => subscription.is_some_and(|subscription| subscription.ends),
            until => standing.until,
            closes_at => standing.until.map(|until| {
                let ends = subscription.is_some_and(|subscription| subscription.ends);
                until.saturating_add(if ends { 0 } else { plans::GRACE_MS })
            }),
            percent => standing.percent(),
            lasts_until => lasts_until(&standing, now_ms()),
            own_keys => standing.own_keys,
            shares,
        },
    ))
}

pub async fn index(user: Authenticated<User>) -> laravel::Result<Response> {
    let standing = plans::standing(user.id).await?;
    let subscription = standing.paid();
    if standing.lapsed().is_some_and(payments::moves) {
        return Ok(Redirect::to("/settings/plan").into_response());
    }

    Ok(inertia::render(
        "Plans",
        props! {
            plans => plans::cards().await?,
            current_id => standing.plan.as_ref().map(|plan| plan.id),
            paid => subscription.is_some_and(|subscription| subscription.gateway().is_some()),
            changes => subscription.is_some_and(payments::moves),
            again => subscription.is_some_and(payments::is_final),
            model => AiModel::pick(None).await.ok().map(|model| model.name),
            open => payments::are_open().await?,
        },
    )
    .into_response())
}

pub async fn checkout(user: Authenticated<User>, input: ValidRequest<PlanChoice>) -> laravel::Result<Json<Checkout>> {
    let plan = plans::find(input.plan_id).await?;
    let ip = input.request().ip().to_string();

    Ok(Json(payments::checkout(&user, &plan, &ip).await?))
}

/// The payment service tells us about the payment a few seconds after it tells the person.
pub async fn done(user: Authenticated<User>, Query(bought): Query<Bought>) -> laravel::Result<Page> {
    let standing = plans::standing(user.id).await?;
    let paid = standing.subscription.is_some_and(|subscription| {
        subscription.gateway().is_some() && subscription.state == "active" && !subscription.ends
    });
    let plan = standing
        .plan
        .filter(|plan| paid && bought.plan.is_none_or(|id| id == plan.id))
        .map(|plan| plan.name);

    Ok(inertia::render("PlanDone", props! { plan }))
}

async fn paid(user: &User) -> laravel::Result<plans::Subscription> {
    plans::standing(user.id).await?.paid().cloned().or_abort(404)
}

pub async fn change(user: Authenticated<User>, Valid(form): Valid<PlanChoice>) -> laravel::Result<Redirect> {
    let subscription = paid(&user).await?;
    payments::change(&subscription, &plans::find(form.plan_id).await?).await?;

    Ok(Redirect::to("/settings/plan"))
}

pub async fn end(user: Authenticated<User>) -> laravel::Result<Redirect> {
    payments::end(&paid(&user).await?).await?;

    Ok(Redirect::back())
}

pub async fn go_on(user: Authenticated<User>) -> laravel::Result<Redirect> {
    payments::go_on(&paid(&user).await?).await?;

    Ok(Redirect::back())
}

pub async fn portal(user: Authenticated<User>) -> laravel::Result<Response> {
    Ok(inertia::location(payments::portal(&paid(&user).await?).await?).into_response())
}

async fn must_be_open() -> laravel::Result<()> {
    laravel::abort_unless(own_keys::open().await?, 404)
}

pub async fn keys(user: Authenticated<User>) -> laravel::Result<Page> {
    must_be_open().await?;

    Ok(inertia::render(
        "Settings/Keys",
        props! {
            keys => own_keys::all(user.id).await?,
            stop_nano => user.own_month_nano,
            spent_nano => own_keys::month_cost(user.id).await?,
        },
    ))
}

pub async fn stop(user: Authenticated<User>, Valid(form): Valid<StopForm>) -> laravel::Result<Redirect> {
    must_be_open().await?;
    let id = user.id;
    db::query!("UPDATE users SET own_month_nano = {form.stop_nano} WHERE id = {id}")
        .update()
        .await?;

    Ok(Redirect::back())
}

pub async fn store_key(
    user: Authenticated<User>,
    Params(kind): Params<ProviderKind>,
    Valid(form): Valid<KeyForm>,
) -> laravel::Result<Redirect> {
    must_be_open().await?;
    own_keys::store(user.id, kind, &form.key).await?;

    Ok(Redirect::back())
}

pub async fn destroy_key(user: Authenticated<User>, Params(kind): Params<ProviderKind>) -> laravel::Result<Redirect> {
    must_be_open().await?;
    let user_id = user.id;
    db::query!("DELETE FROM own_keys WHERE user_id = {user_id} AND kind = {kind}")
        .delete()
        .await?;

    Ok(Redirect::back())
}
