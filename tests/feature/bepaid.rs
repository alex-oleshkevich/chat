use app::actions::payments::{self, bepaid};
use app::actions::{accounts, plans, profit};
use app::models::User;
use aws_lc_rs::rand::SystemRandom;
use aws_lc_rs::rsa::KeyPair;
use aws_lc_rs::signature::{KeyPair as _, RSA_PKCS1_SHA256};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use laravel::db;
use laravel::http::client;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::admins::hired;
use crate::support::{admin_id, person};

const DAY: i64 = 24 * 60 * 60 * 1000;

fn key() -> KeyPair {
    KeyPair::from_der(include_bytes!("keys/clerk.der")).unwrap()
}

fn belarus() -> Application {
    app::testing::configure()
        .with_env("PAYMENTS", "bepaid")
        .with_env("BEPAID_SHOP_ID", "361")
        .with_env("BEPAID_SECRET_KEY", "shop_secret")
        .with_env("BEPAID_PUBLIC_KEY", STANDARD.encode(key().public_key().as_ref()))
        .create()
}

async fn bepaid_says(app: &Application, letter: &Value) -> TestResponse {
    let (key, body) = (key(), letter.to_string());
    let mut signature = vec![0; key.public_modulus_len()];
    key.sign(&RSA_PKCS1_SHA256, &SystemRandom::new(), body.as_bytes(), &mut signature)
        .unwrap();

    app.post("/webhooks/bepaid")
        .header("content-type", "application/json")
        .header("content-signature", STANDARD.encode(signature))
        .body(body)
        .await
}

/// Days from this midnight, so that one moment is the same in every letter.
fn ms_of(days: i64) -> i64 {
    laravel::now().timestamp().as_millisecond() / DAY * DAY + days * DAY
}

fn at(days: i64) -> String {
    laravel::time::Timestamp::from_millisecond(ms_of(days))
        .unwrap()
        .to_string()
}

/// A payment `paid` days from now for the time until `until`.
fn letter(user: &User, id: &str, plan_id: i64, state: &str, (paid, until): (i64, i64)) -> Value {
    json!({
        "id": id, "state": state, "tracking_id": bepaid::mark(user.id, plan_id, 6000).unwrap(),
        "created_at": at(paid), "renew_at": at(until), "active_to": at(until),
        "customer": { "id": "cst_1" },
        "plan": { "id": "pln_1", "currency": "BYN", "test": true, "plan": { "amount": 6000, "interval": 1, "interval_unit": "month" } },
        "last_transaction": { "uid": format!("{id}:{paid}"), "status": "successful", "created_at": at(paid) },
    })
}

async fn set_rate() {
    db::query!("UPDATE platform SET rate_permille = 3000, card_fee_permille = 24, vat_permille = 200")
        .update()
        .await
        .unwrap();
}

async fn plan_of(user: &User) -> Option<String> {
    plans::standing(user.id).await.unwrap().plan.map(|plan| plan.name)
}

#[laravel::test(app = belarus)]
async fn a_person_pays_on_the_page_of_bepaid(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let api = client::fake().with(
        "https://api.bepaid.by/subscriptions",
        json!({ "id": "sbs_1", "state": "redirecting", "redirect_url": "https://checkout.bepaid.by/v2/checkout?token=1" }),
    );
    let pay = async || {
        app.post("/plan/checkout")
            .acting_as(&user)
            .json(json!({ "plan_id": 2 }))
            .await
    };

    // Nobody said yet what a ruble is worth.
    pay().await.assert_not_found();
    set_rate().await;
    // A dollar price and a rate do not set a price in rubles.
    pay().await.assert_not_found();
    assert!(plans::cards().await?.is_empty());
    db::query!("UPDATE plans SET bepaid_cents = 6000 WHERE id = 2")
        .update()
        .await?;
    assert_eq!(plans::cards().await?[0].price_cents, 6000);
    let answer = pay().await;
    answer.assert_ok();
    let answer: Value = serde_json::from_str(&answer.text())?;
    assert_eq!(
        answer,
        json!({ "way": "page", "url": "https://checkout.bepaid.by/v2/checkout?token=1" })
    );
    api.assert_sent(|request| {
        let data = request.data();
        data["plan"]["currency"] == "BYN"
            && data["plan"]["plan"] == json!({ "amount": 6000, "interval": 1, "interval_unit": "month" })
            && data["plan"]["test"] == true
            && data["plan"]["number_payment_attempts"] == 8
            && data["notification_url"].as_str().unwrap().ends_with("/webhooks/bepaid")
            && data["return_url"].as_str().unwrap().ends_with("/plan/done?plan=2")
    });
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_letter_brings_the_plan_and_the_payment_in_dollars_once(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let first = letter(&user, "sbs_1", 2, "active", (-1, 29));

    bepaid_says(&app, &letter(&user, "sbs_1", 2, "redirecting", (-1, 29)))
        .await
        .assert_ok();
    assert_eq!(plan_of(&user).await, None);
    for _ in 0..2 {
        bepaid_says(&app, &first).await.assert_ok();
    }

    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(-1), Some(ms_of(29))));
    let row = db::query!("SELECT count(*) AS payments, sum(total_cents) AS total, sum(tax_cents) AS tax, sum(fee_cents) AS fee FROM payments")
        .select_one()
        .await?
        .unwrap();
    assert_eq!(
        (
            row.try_get::<i64>("payments")?,
            row.try_get::<i64>("total")?,
            row.try_get::<i64>("tax")?,
            row.try_get::<i64>("fee")?
        ),
        (1, 2000, 333, 48)
    );
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_letter_that_is_forged_or_from_live_mode_changes_nothing(app: Application) {
    let user = person("ann@example.com").await;
    set_rate().await;
    let mut letter = letter(&user, "sbs_1", 2, "active", (-1, 29));

    app.post("/webhooks/bepaid")
        .header("content-type", "application/json")
        .header("content-signature", STANDARD.encode([1; 256]))
        .body(letter.to_string())
        .await
        .assert_unauthorized();
    letter["plan"]["test"] = json!(false);
    bepaid_says(&app, &letter).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);
}

#[laravel::test(app = belarus)]
async fn an_unpaid_renewal_keeps_the_old_period_until_the_money_comes(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-32, -2))).await;

    let mut failed = letter(&user, "sbs_1", 2, "failed_attempt", (-1, -2));
    failed["last_transaction"]["status"] = json!("failed");
    bepaid_says(&app, &failed).await.assert_ok();
    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(-32), Some(ms_of(-2))));
    assert_eq!(standing.subscription.unwrap().state, "past_due");

    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (0, 30))).await;
    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(0), Some(ms_of(30))));

    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_late_paid_month_keeps_the_failure_of_the_next_renewal(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let first = letter(&user, "sbs_1", 2, "active", (-62, -32));
    let paid = letter(&user, "sbs_1", 2, "active", (-32, -2));
    let mut failed = letter(&user, "sbs_1", 2, "failed_attempt", (-1, -2));
    failed["last_transaction"]["status"] = json!("failed");

    for event in [&first, &failed, &paid, &paid, &first] {
        bepaid_says(&app, event).await.assert_ok();
    }
    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(-32), Some(ms_of(-2))));
    let subscription = standing.subscription.unwrap();
    assert_eq!((subscription.state.as_str(), subscription.ends), ("past_due", false));
    assert_eq!(
        db::query!("SELECT count(*) FROM payments").scalar::<i64>().await?,
        Some(2)
    );
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_declined_first_payment_gives_nothing(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    db::query!("UPDATE plans SET hidden = true WHERE id = 2")
        .update()
        .await?;
    let mut failed = letter(&user, "sbs_1", 2, "failed", (-1, 29));
    failed["last_transaction"]["status"] = json!("failed");

    bepaid_says(&app, &failed).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_plan_works_for_the_grace_time_when_bepaid_gives_up(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-62, -32))).await;
    let paid = letter(&user, "sbs_1", 2, "active", (-32, -2));

    // After an error of the bank the attempts run out within hours.
    let mut failed = letter(&user, "sbs_1", 2, "error", (-1, -2));
    failed["last_transaction"]["status"] = json!("error");
    for _ in 0..2 {
        bepaid_says(&app, &failed).await.assert_ok();
        bepaid_says(&app, &paid).await.assert_ok();
        let standing = plans::standing(user.id).await?;
        assert_eq!((standing.since, standing.until), (ms_of(-32), Some(ms_of(5))));
        let subscription = standing.subscription.unwrap();
        assert_eq!((subscription.state.as_str(), subscription.ends), ("past_due", true));
        // The letter about the attempt itself may come after the letter about the end.
        let mut attempt = failed.clone();
        attempt["state"] = json!("failed_attempt");
        bepaid_says(&app, &attempt).await.assert_ok();
    }
    app.get("/settings/plan")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("unpaid", true)
        .equals("closes_at", ms_of(5));
    let told = plans::history(user.id).await?;
    assert_eq!(told.iter().filter(|event| event.what == "unpaid").count(), 1);

    db::query!("UPDATE subscriptions SET period_end = 1").update().await?;
    payments::close_finished().await?;
    bepaid_says(&app, &failed).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_plan_that_stopped_for_lack_of_payment_is_bought_anew(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-40, -10))).await;
    let mut failed = letter(&user, "sbs_1", 2, "failed_attempt", (-9, -10));
    failed["last_transaction"]["status"] = json!("failed");
    bepaid_says(&app, &failed).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);

    // There is no page to change the card, so a new purchase takes the place of the old one.
    app.get("/plans").acting_as(&user).await.assert_ok();
    let api = client::fake().with(
        "https://api.bepaid.by/subscriptions/sbs_1/cancel",
        json!({ "id": "sbs_1", "state": "canceled" }),
    );
    bepaid_says(&app, &letter(&user, "sbs_2", 2, "active", (0, 30))).await;
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sbs_1/cancel"));
    assert_eq!(plan_of(&user).await.as_deref(), Some("Plus"));
    Ok(())
}

#[laravel::test(app = belarus)]
async fn an_ended_subscription_works_until_the_paid_time_is_over(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let first = letter(&user, "sbs_1", 2, "active", (-1, 29));
    bepaid_says(&app, &first).await;
    let _api = client::fake().with(
        "https://api.bepaid.by/subscriptions/sbs_1/cancel",
        json!({
            "id": "sbs_1", "state": "canceled", "tracking_id": first["tracking_id"], "plan": { "id": "pln_1" },
            "cancelled_at": laravel::now().timestamp().to_string(), "active_to": at(29), "renew_at": null,
        }),
    );

    app.post("/plan/end").acting_as(&user).await.assert_redirect();
    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(-1), Some(ms_of(29))));
    assert!(standing.subscription.unwrap().ends);
    // A letter that was late does not bring it back.
    bepaid_says(&app, &first).await.assert_ok();
    assert!(plans::standing(user.id).await?.subscription.unwrap().ends);
    app.delete("/plan/end").acting_as(&user).await.assert_status(409);

    payments::close_finished().await?;
    assert_eq!(plan_of(&user).await.as_deref(), Some("Plus"));
    db::query!("UPDATE subscriptions SET period_end = 1").update().await?;
    payments::close_finished().await?;
    assert!(plans::people().await?.is_empty());
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_new_plan_works_at_once_and_the_old_one_is_cancelled_until_it_works(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 1, "active", (-10, 20))).await;

    {
        let _api = client::fake().with("https://api.bepaid.by/*", 503);
        bepaid_says(&app, &letter(&user, "sbs_2", 3, "active", (0, 30)))
            .await
            .assert_ok();
    }
    assert_eq!(plan_of(&user).await.as_deref(), Some("Pro"));

    // bePaid does not cancel twice, and what is cancelled already is no obstacle.
    let api = client::fake()
        .with("https://api.bepaid.by/subscriptions/sbs_1/cancel", 422)
        .with(
            "https://api.bepaid.by/subscriptions/sbs_1",
            json!({ "id": "sbs_1", "state": "canceled" }),
        );
    payments::end_abandoned().await?;
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sbs_1/cancel"));
    assert_eq!(waiting_for_cancel().await?, 0);

    // The old one never comes back, whenever its letters come.
    let mut canceled = letter(&user, "sbs_1", 1, "canceled", (-10, 20));
    canceled["cancelled_at"] = json!(at(2));
    bepaid_says(&app, &canceled).await.assert_ok();
    assert_eq!(plan_of(&user).await.as_deref(), Some("Pro"));
    bepaid_says(&app, &letter(&user, "sbs_1", 1, "active", (3, 33)))
        .await
        .assert_ok();
    assert_eq!(plan_of(&user).await.as_deref(), Some("Pro"));
    Ok(())
}

async fn waiting_for_cancel() -> laravel::Result<i64> {
    Ok(db::query!("SELECT count(*) FROM former_subscriptions WHERE renews")
        .scalar()
        .await?
        .unwrap_or(0))
}

#[laravel::test(app = belarus)]
async fn of_two_payments_the_later_one_stays_in_any_order_of_letters(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let api = client::fake().with(
        "https://api.bepaid.by/subscriptions/sbs_1/cancel",
        json!({ "id": "sbs_1", "state": "canceled" }),
    );

    bepaid_says(&app, &letter(&user, "sbs_2", 3, "active", (-1, 29))).await;
    bepaid_says(&app, &letter(&user, "sbs_1", 1, "active", (-2, 28)))
        .await
        .assert_ok();

    assert_eq!(plan_of(&user).await.as_deref(), Some("Pro"));
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sbs_1/cancel"));
    assert_eq!(waiting_for_cancel().await?, 0);
    // Both were paid.
    assert_eq!(
        db::query!("SELECT count(*) FROM payments").scalar::<i64>().await?,
        Some(2)
    );
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_month_paid_just_before_the_end_is_not_lost(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-32, -1))).await;
    let mut canceled = letter(&user, "sbs_1", 2, "canceled", (-1, 29));
    canceled["cancelled_at"] = json!(at(0));
    for field in ["active_to", "renew_at"] {
        canceled[field] = json!(null);
    }
    bepaid_says(&app, &canceled).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);

    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-1, 29)))
        .await
        .assert_ok();
    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(-1), Some(ms_of(29))));
    assert!(standing.subscription.unwrap().ends);
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_cancel_that_comes_before_the_payment_is_remembered(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let mut canceled = letter(&user, "sbs_1", 2, "canceled", (-1, 29));
    canceled["last_transaction"] = json!(null);

    bepaid_says(&app, &canceled).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);
    for _ in 0..2 {
        bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-1, 29))).await;
        assert_eq!(plan_of(&user).await.as_deref(), Some("Plus"));
        assert!(plans::standing(user.id).await?.subscription.unwrap().ends);
    }

    // It cannot be renewed, so the same plan is on sale again.
    app.get("/plans")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("again", true);
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_mark_that_does_not_fit_the_price_gives_no_plan(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;

    let mut cheap = letter(&user, "sbs_1", 4, "active", (-1, 29));
    cheap["plan"]["plan"]["amount"] = json!(100);
    bepaid_says(&app, &cheap).await.assert_ok();
    let mut open = letter(&user, "sbs_2", 4, "active", (-1, 29));
    open["tracking_id"] = json!(format!("{}-4-6000-1", user.id));
    bepaid_says(&app, &open).await.assert_ok();
    assert_eq!(plan_of(&user).await, None);

    // The longest numbers still fit into the 255 characters of bePaid.
    assert!(bepaid::mark(9_999_999_999, 9_999, 99_999_999)?.len() <= 255);
    Ok(())
}

#[laravel::test(app = belarus)]
async fn the_page_after_the_payment_waits_for_the_plan_that_was_bought(app: Application) {
    let user = person("ann@example.com").await;
    set_rate().await;
    let page = async || app.get("/plan/done?plan=3").acting_as(&user).await.assert_inertia();

    bepaid_says(&app, &letter(&user, "sbs_1", 1, "active", (-2, 28))).await;
    page().await.equals("plan", json!(null));
    let _api = client::fake().with("https://api.bepaid.by/*", 503);
    bepaid_says(&app, &letter(&user, "sbs_2", 3, "active", (-1, 29))).await;
    page().await.equals("plan", "Pro");
}

#[laravel::test(app = belarus)]
async fn a_subscription_of_another_service_is_replaced_and_not_moved(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let (start, end) = (ms_of(-1), ms_of(29));
    db::query!(
        "INSERT INTO subscriptions (user_id, plan_id, source, state, period_start, period_end, outer_id, created_at)
         VALUES ({user.id}, 1, 'paddle', 'active', {start}, {end}, 'sub_1', {start})"
    )
    .insert()
    .await?;

    app.get("/plans")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("paid", true)
        .equals("changes", false);
    app.get("/settings/plan")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("plan.price_cents", json!(null));
    app.put("/plan")
        .acting_as(&user)
        .json(json!({ "plan_id": 3 }))
        .await
        .assert_status(409);

    // Paddle refuses, because the end is already planned there.
    let api = client::fake()
        .with("https://sandbox-api.paddle.com/subscriptions/sub_1/cancel", 409)
        .with(
            "https://sandbox-api.paddle.com/subscriptions/sub_1",
            json!({ "data": { "id": "sub_1", "status": "active", "scheduled_change": { "action": "cancel" } } }),
        );
    bepaid_says(&app, &letter(&user, "sbs_1", 3, "active", (0, 30))).await;
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sub_1/cancel"));
    assert_eq!(plan_of(&user).await.as_deref(), Some("Pro"));
    assert_eq!(waiting_for_cancel().await?, 0);
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_refund_is_taken_from_the_profit(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (0, 30))).await;
    let refund = json!({ "transaction": {
        "uid": "refund_1", "parent_uid": "sbs_1:0", "type": "refund", "status": "successful", "amount": 6000,
        "currency": "BYN", "test": true, "created_at": at(0),
    } });
    // The ruble fell since, and the money goes back at the rate it came with.
    db::query!("UPDATE platform SET rate_permille = 4000").update().await?;
    for _ in 0..2 {
        bepaid_says(&app, &refund).await.assert_ok();
    }
    let mut early = refund.clone();
    early["transaction"]["parent_uid"] = json!("sbs_9:0");
    bepaid_says(&app, &early).await.assert_status(409);

    let month = at(0)[..7].to_owned();
    let profit = profit::month(&month).await?;
    let sum = |of: fn(&profit::Line) -> i64| profit.lines.iter().map(of).sum::<i64>() / 10_000_000;
    assert_eq!((sum(|line| line.received_nano), sum(|line| line.fee_nano)), (0, 48));
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_subscription_of_someone_who_left_is_cancelled(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    bepaid_says(&app, &letter(&user, "sbs_1", 2, "active", (-1, 29))).await;
    let api = client::fake().with(
        "https://api.bepaid.by/subscriptions/sbs_1/cancel",
        json!({ "id": "sbs_1", "state": "canceled", "plan": { "test": false } }),
    );

    accounts::close(user).await?;
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sbs_1/cancel"));
    assert_eq!(
        db::query!("SELECT ends FROM subscriptions").scalar::<bool>().await?,
        Some(true)
    );
    Ok(())
}

#[laravel::test(app = belarus)]
async fn a_payment_that_comes_after_the_person_left_is_not_renewed(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    set_rate().await;
    let paid = letter(&user, "sbs_1", 2, "active", (-1, 29));
    accounts::close(user).await?;
    bepaid_says(&app, &paid).await.assert_ok();

    let api = client::fake().with(
        "https://api.bepaid.by/subscriptions/sbs_1/cancel",
        json!({ "id": "sbs_1", "state": "canceled" }),
    );
    payments::end_abandoned().await?;
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sbs_1/cancel"));
    assert_eq!(
        db::query!("SELECT ends FROM subscriptions").scalar::<bool>().await?,
        Some(true)
    );
    Ok(())
}

#[laravel::test(app = belarus)]
async fn the_pages_speak_of_bepaid_and_rubles(app: Application) {
    let user = person("ann@example.com").await;
    set_rate().await;

    let plans = app.get("/plans").acting_as(&user).await;
    plans.assert_ok().assert_see("BYN");
    let policy = plans.header("content-security-policy").unwrap_or_default().to_owned();
    assert!(!policy.contains("paddle"));
    for page in ["privacy", "terms", "refunds"] {
        let text = app.get(format!("/legal/{page}")).await.assert_ok().text();
        assert!(text.contains("bePaid") && !text.contains("Paddle"), "{page}");
        assert!(!text.contains(":company") && !text.contains(":seller"), "{page}");
    }
}

#[laravel::test(app = belarus)]
async fn an_admin_cannot_save_prices_without_the_rate(app: Application) -> laravel::Result<()> {
    hired(&app, "rita@example.com").await;
    let save = async |currency: &str, rate: i64, plans: Value| {
        app.put("/admin/plans")
            .with_session(json!({ "admin": [admin_id().await, 2, i64::MAX] }))
            .json(json!({
                "currency": currency, "plans": plans, "markups": [], "trial_nano": 0, "trial_files_bytes": 1, "trial_loops": 1, "free_answers": 5,
                "own_keys_open": false, "own_files_bytes": 1, "own_loops": 1, "model_fee_permille": 55, "vat_permille": 200,
                "disk_gb_nano": 80_000_000, "computer_hour_nano": 550_000_000, "rate_permille": rate, "card_fee_permille": 24,
            }))
            .await
    };

    save("BYN", 0, json!([])).await.assert_invalid(&["rate_permille"]);
    save("USD", 3000, json!([])).await.assert_status(409);
    save("BYN", 3000, json!([])).await.assert_invalid(&["plans"]);
    db::query!("UPDATE plans SET bepaid_cents = paddle_cents * 4, paddle_price = 'pri_' || lower(name)")
        .update()
        .await?;
    save("BYN", 3000, json!([])).await.assert_redirect();
    assert!(payments::are_open().await?);

    // The price in Paddle stays from before the switch, and does not keep a plan from being hidden.
    let hidden = json!([{
        "id": 1, "name": "Start", "price_cents": 4200, "inside_nano": 1, "files_bytes": 1, "loops": 1, "computer_hours": 0,
        "hidden": true, "paddle_price": null,
    }]);
    save("BYN", 3000, hidden).await.assert_redirect();
    let plan = plans::find(1).await?;
    assert_eq!(plan.price_cents, 4200);
    assert_eq!(plan.paddle_price.as_deref(), Some("pri_start"));
    assert_eq!(
        db::query!("SELECT paddle_cents FROM plans WHERE id = 1")
            .scalar::<i64>()
            .await?,
        Some(1000)
    );
    Ok(())
}
