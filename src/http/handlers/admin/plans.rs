use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, lang};
use serde::Serialize;

use crate::actions::payments::Gateway;
use crate::actions::profit::{self, Bill};
use crate::actions::{admins, plans};
use crate::http::handlers::admin::overview::Month;
use crate::models::User;
use crate::support::turn;

#[derive(Serialize, db::FromRow)]
struct Rules {
    trial_nano: i64,
    trial_files_bytes: i64,
    trial_loops: i64,
    free_answers: i64,
    own_keys_open: bool,
    own_files_bytes: i64,
    own_loops: i64,
    model_fee_permille: i64,
    vat_permille: i64,
    disk_gb_nano: i64,
    computer_hour_nano: i64,
    rate_permille: i64,
    card_fee_permille: i64,
}

#[laravel::input]
#[validate(anyone)]
pub struct PlanForm {
    id: i64,
    hidden: bool,
    #[validate(min_value(0), max_value(744))]
    computer_hours: i64,
    #[validate(min_length(1), max_length(40))]
    name: String,
    #[validate(min_value(100))]
    price_cents: i64,
    #[validate(min_value(0))]
    inside_nano: i64,
    #[validate(min_value(0))]
    files_bytes: i64,
    #[validate(min_value(0))]
    loops: i64,
    #[validate(max_length(60))]
    paddle_price: Option<String>,
}

#[derive(Serialize, db::FromRow)]
pub struct Markup {
    kind: String,
    permille: i64,
}

pub async fn markups() -> laravel::Result<Vec<Markup>> {
    db::query!("SELECT kind, permille FROM markups").select_as().await
}

#[laravel::input]
#[validate(anyone)]
pub struct MarkupForm {
    #[validate(max_length(20))]
    kind: String,
    #[validate(between(1_000, 100_000))]
    permille: i64,
}

#[laravel::input]
#[validate(anyone)]
pub struct PlansForm {
    currency: String,
    #[validate(max_items(20), nested)]
    markups: Vec<MarkupForm>,
    #[validate(max_items(500), nested)]
    plans: Vec<PlanForm>,
    #[validate(min_value(0))]
    trial_nano: i64,
    #[validate(min_value(0))]
    trial_files_bytes: i64,
    #[validate(min_value(0))]
    trial_loops: i64,
    #[validate(between(0, 1000))]
    free_answers: i64,
    own_keys_open: bool,
    #[validate(min_value(0))]
    own_files_bytes: i64,
    #[validate(min_value(0))]
    own_loops: i64,
    #[validate(min_value(0), max_value(500))]
    model_fee_permille: i64,
    #[validate(min_value(0), max_value(500))]
    vat_permille: i64,
    #[validate(min_value(0))]
    disk_gb_nano: i64,
    #[validate(min_value(0))]
    computer_hour_nano: i64,
    #[validate(between(0, 1_000_000))]
    rate_permille: i64,
    #[validate(between(0, 500))]
    card_fee_permille: i64,
}

#[laravel::input]
#[validate(anyone)]
pub struct BillForm {
    #[validate(min_length(1), max_length(60))]
    name: String,
    #[validate(min_value(0), max_value(100_000_000))]
    cents: i64,
}

#[laravel::input]
#[validate(anyone)]
pub struct BillsForm {
    #[validate(max_length(7))]
    month: String,
    #[validate(max_items(50), nested)]
    bills: Vec<BillForm>,
}

#[laravel::input]
#[validate(anyone)]
pub struct GiftForm {
    /// Nothing takes the given plan back.
    plan_id: Option<i64>,
}

#[laravel::input]
#[validate(anyone)]
pub struct ExtraForm {
    #[validate(min_value(10_000_000), max_value(1_000_000_000_000))]
    nano: i64,
    #[validate(min_length(1), max_length(200))]
    reason: String,
}

pub async fn index() -> laravel::Result<Page> {
    let rules: Option<Rules> = db::query!(
        "SELECT trial_nano, trial_files_bytes, trial_loops, free_answers, own_keys_open, own_files_bytes, own_loops, model_fee_permille,
           vat_permille, disk_gb_nano, computer_hour_nano, rate_permille, card_fee_permille FROM platform"
    )
    .select_one_as()
    .await?;
    let enabled = db::query!("SELECT computers_enabled FROM platform")
        .scalar::<bool>()
        .await?;
    let configured = db::query!("SELECT sprites_token IS NOT NULL FROM platform")
        .scalar::<bool>()
        .await?;
    let markups = markups().await?;

    Ok(inertia::render(
        "Admin/Plans",
        props! { plans => plans::all().await?, people => plans::people().await?, rules, seller => Gateway::current().seller(), markups, enabled, configured },
    ))
}

pub async fn update(Valid(form): Valid<PlansForm>) -> laravel::Result<Redirect> {
    let gateway = Gateway::current();
    laravel::abort_unless(form.currency == gateway.currency(), 409)?;
    let bepaid = gateway == Gateway::Bepaid;
    if gateway.fixed_terms().is_none() && form.rate_permille == 0 {
        invalid!(rate_permille => lang::get!("Write how much a dollar costs."));
    }
    turn::write(async |_| {
        for plan in &form.plans {
            let price = plan.paddle_price.as_deref().map(str::trim).filter(|price| !bepaid && !price.is_empty());
            if plan.hidden && (price.is_some() || db::query!("SELECT 1 FROM subscriptions WHERE plan_id={plan.id} AND source<>'gift' AND state<>'ended' LIMIT 1").scalar::<i64>().await?.is_some()) {
                laravel::abort!(422, "A hidden plan cannot have a Paddle price or paid subscriptions");
            }
            if plan.name.trim().is_empty() || db::query!("SELECT 1 FROM plans WHERE paddle_price = {price} AND id <> {plan.id}").scalar::<i64>().await?.is_some() {
                laravel::abort!(422, "Invalid name or duplicate Paddle price");
            }
            if plan.id == 0 {
                let (usd, byn) = if bepaid { (0, plan.price_cents) } else { (plan.price_cents, 0) };
                db::query!("INSERT INTO plans(name, paddle_cents, bepaid_cents, inside_nano, files_bytes, loops, paddle_price, hidden, computer_hours)
                 VALUES ({plan.name},{usd},{byn},{plan.inside_nano},{plan.files_bytes},{plan.loops},{price},{plan.hidden},{plan.computer_hours})").insert().await?;
                continue;
            }
            db::query!(
                "UPDATE plans SET hidden = {plan.hidden}, computer_hours = {plan.computer_hours}, name = {plan.name},
                   paddle_cents = CASE WHEN {bepaid} THEN paddle_cents ELSE {plan.price_cents} END,
                   bepaid_cents = CASE WHEN {bepaid} THEN {plan.price_cents} ELSE bepaid_cents END,
                   paddle_price = CASE WHEN {bepaid} THEN paddle_price ELSE {price} END,
                   inside_nano = {plan.inside_nano}, files_bytes = {plan.files_bytes}, loops = {plan.loops} WHERE id = {plan.id}"
            )
            .update()
            .await?;
        }
        for MarkupForm { kind, permille } in &form.markups {
            db::query!("UPDATE markups SET permille = {permille} WHERE kind = {kind}")
                .update()
                .await?;
        }
        db::query!(
            "UPDATE platform SET trial_nano = {form.trial_nano}, trial_files_bytes = {form.trial_files_bytes},
               trial_loops = {form.trial_loops}, free_answers = {form.free_answers}, own_keys_open = {form.own_keys_open}, own_files_bytes = {form.own_files_bytes},
               own_loops = {form.own_loops}, model_fee_permille = {form.model_fee_permille},
               vat_permille = {form.vat_permille}, disk_gb_nano = {form.disk_gb_nano}, computer_hour_nano = {form.computer_hour_nano},
               rate_permille = CASE WHEN {bepaid} THEN {form.rate_permille} ELSE rate_permille END,
               card_fee_permille = CASE WHEN {bepaid} THEN {form.card_fee_permille} ELSE card_fee_permille END"
        )
        .update()
        .await?;

        plans::check_prices().await
    })
    .await?;

    Ok(Redirect::back())
}

pub async fn give(
    Params(id): Params<i64>,
    session: Session,
    Valid(form): Valid<GiftForm>,
) -> laravel::Result<Redirect> {
    let admin = admins::current(&session).await?.or_abort(404)?;
    User::find_or_fail(id).await?;
    match form.plan_id {
        Some(plan_id) => plans::give(id, &plans::find(plan_id).await?).await?,
        None => plans::take_back(id).await?,
    }

    tracing::info!(admin_id=admin.id,user_id=id,plan_id=?form.plan_id,"admin changed account plan");
    Ok(Redirect::back())
}

pub async fn add(
    Params(id): Params<i64>,
    session: Session,
    Valid(form): Valid<ExtraForm>,
) -> laravel::Result<Redirect> {
    let admin = admins::current(&session).await?.or_abort(404)?;
    User::find_or_fail(id).await?;
    plans::add(id, form.nano, form.reason.trim(), &admin.name).await?;

    Ok(Redirect::back())
}

pub async fn profit(Query(query): Query<Month>) -> laravel::Result<Page> {
    Ok(inertia::render(
        "Admin/Profit",
        props! { profit => profit::month(&query.month).await? },
    ))
}

pub async fn save_bills(Valid(form): Valid<BillsForm>) -> laravel::Result<Redirect> {
    let bills: Vec<Bill> = form
        .bills
        .into_iter()
        .map(|BillForm { name, cents }| Bill { name, cents })
        .collect();
    profit::save_bills(&form.month, &bills).await?;

    Ok(Redirect::back())
}
