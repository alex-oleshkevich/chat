use crate::support::{add_model, bill, connect_model, person, settled, start_chat};
use app::actions::identity::Profile;
use app::actions::payments::{self, paddle};
use app::actions::{accounts, budgets, charges, media, own_keys, plans, profit, reports, stats};
use app::models::{AiModel, Seat, User};
use app::support::clock::now_ms;
use laravel::db;
use laravel::http::client;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

async fn ask(app: &Application, user: &User) -> TestResponse {
    app.post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{}", laravel::str::random(12)), "content": "Hi" }))
        .await
}

async fn paddle_says(app: &Application, event: &Value) -> TestResponse {
    let body = event.to_string();
    let sent_at = laravel::now().timestamp().as_second();
    let key = aws_lc_rs::hmac::Key::new(aws_lc_rs::hmac::HMAC_SHA256, b"pdl_ntfset_secret");
    let signature: String = aws_lc_rs::hmac::sign(&key, format!("{sent_at}:{body}").as_bytes())
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();

    app.post("/webhooks/paddle")
        .header("content-type", "application/json")
        .header("paddle-signature", format!("ts={sent_at};h1={signature}"))
        .body(body)
        .await
}

fn subscription(user: &User, id: &str, price: &str, status: &str, minute: i64) -> Value {
    let at = |days: i64| {
        laravel::now()
            .timestamp()
            .checked_add(laravel::time::Span::new().hours(days * 24))
            .unwrap()
            .to_string()
    };
    json!({
        "event_type": "subscription.updated",
        "occurred_at": format!("2026-12-26T10:{minute:02}:00Z"),
        "data": {
            "id": id, "status": status, "customer_id": "ctm_1",
            "custom_data": { "buyer": paddle::buyer(user.id).unwrap() },
            "items": [{ "price": { "id": price } }],
            "current_billing_period": { "starts_at": at(-1), "ends_at": at(29) },
        },
    })
}

async fn plan_of(user: &User) -> Option<String> {
    plans::standing(user.id).await.unwrap().plan.map(|plan| plan.name)
}

async fn price_plans() {
    db::query!("UPDATE plans SET paddle_price = 'pri_' || lower(name)")
        .update()
        .await
        .unwrap();
}

#[laravel::test]
async fn a_used_up_trial_asks_for_a_plan_and_a_plan_lets_work_go_on(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    price_plans().await;
    db::query!("UPDATE platform SET trial_nano = 1000").update().await?;

    ask(&app, &user).await.assert_status(402);
    paddle_says(&app, &subscription(&user, "sub_1", "pri_plus", "active", 1))
        .await
        .assert_no_content();
    assert_eq!(plan_of(&user).await.as_deref(), Some("Plus"));
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;

    let page = app.get("/settings/plan").acting_as(&user).await;
    page.assert_ok().assert_see("Plus");
    assert!(!page.text().contains("inside_nano"));
    Ok(())
}

#[laravel::test]
async fn an_old_letter_does_not_undo_a_new_one(app: Application) {
    let user = person("ann@example.com").await;
    price_plans().await;

    paddle_says(&app, &subscription(&user, "sub_1", "pri_pro", "active", 5)).await;
    paddle_says(&app, &subscription(&user, "sub_1", "pri_start", "active", 2)).await;
    assert_eq!(plan_of(&user).await.as_deref(), Some("Pro"));

    paddle_says(&app, &subscription(&user, "sub_1", "pri_pro", "canceled", 9)).await;
    assert_eq!(plan_of(&user).await, None);

    paddle_says(&app, &subscription(&user, "sub_2", "pri_max", "active", 10)).await;
    paddle_says(&app, &subscription(&user, "sub_1", "pri_pro", "canceled", 11)).await;
    paddle_says(&app, &subscription(&user, "sub_1", "pri_pro", "active", 8)).await;
    assert_eq!(plan_of(&user).await.as_deref(), Some("Max"));

    // The third one was ended before the letter about its start came.
    paddle_says(&app, &subscription(&user, "sub_3", "pri_plus", "canceled", 13)).await;
    paddle_says(&app, &subscription(&user, "sub_3", "pri_plus", "active", 12)).await;
    assert_eq!(plan_of(&user).await.as_deref(), Some("Max"));
}

#[laravel::test]
async fn the_letter_about_the_end_of_the_old_plan_does_not_touch_the_new_one(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    paddle_says(&app, &subscription(&user, "sub_1", "pri_start", "active", 1)).await;
    let mut ending = subscription(&user, "sub_1", "pri_start", "active", 9);
    ending["data"]["scheduled_change"] = json!({ "action": "cancel" });
    let api = client::fake().with(
        "https://sandbox-api.paddle.com/subscriptions/sub_1/cancel",
        json!({ "data": ending["data"] }),
    );

    paddle_says(&app, &subscription(&user, "sub_2", "pri_max", "active", 5)).await;
    api.assert_sent(|request| request.url().ends_with("/subscriptions/sub_1/cancel"));
    // Paddle tells about this cancel itself, and that letter is newer than the last one about the new plan.
    paddle_says(&app, &ending).await.assert_no_content();

    let subscription = plans::standing(user.id).await?.subscription.unwrap();
    assert_eq!(
        (subscription.outer_id.as_deref(), subscription.ends),
        (Some("sub_2"), false)
    );
    assert_eq!(plan_of(&user).await.as_deref(), Some("Max"));
    api.assert_not_sent(|request| request.url().contains("sub_2"));
    Ok(())
}

#[laravel::test]
async fn a_closed_account_gives_no_second_trial(app: Application) -> laravel::Result<()> {
    connect_model().await;
    ask(&app, &person("bob@example.com").await).await.assert_ok();

    accounts::close(person("ann@example.com").await).await?;
    let again = accounts::register(&Profile {
        clerk_id: "user_again".to_owned(),
        email: "Ann@example.com".to_owned(),
        name: "Ann".to_owned(),
    })
    .await?;

    assert_eq!(plans::standing(again.id).await?.inside_nano, 0);
    ask(&app, &again).await.assert_status(402);
    Ok(())
}

#[laravel::test]
async fn a_plan_of_someone_who_left_is_cancelled_until_it_works(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    paddle_says(&app, &subscription(&user, "sub_1", "pri_plus", "active", 1)).await;
    let ends = async || {
        db::query!("SELECT ends FROM subscriptions WHERE outer_id = 'sub_1'")
            .scalar::<bool>()
            .await
    };

    let mut ended = subscription(&user, "sub_1", "pri_plus", "active", 2)["data"].clone();
    {
        let _paddle = client::fake().with("sandbox-api.paddle.com/*", 503);
        accounts::close(user).await?;
    }
    assert_eq!(ends().await?, Some(false));

    ended["scheduled_change"] = json!({ "action": "cancel" });
    let _paddle = client::fake().with(
        "https://sandbox-api.paddle.com/subscriptions/sub_1/cancel",
        json!({ "data": ended }),
    );
    payments::end_abandoned().await?;
    assert_eq!(ends().await?, Some(true));
    Ok(())
}

#[laravel::test]
async fn a_letter_with_a_wrong_signature_changes_nothing(app: Application) {
    let user = person("ann@example.com").await;
    price_plans().await;

    app.post("/webhooks/paddle")
        .header("content-type", "application/json")
        .header("paddle-signature", "ts=1;h1=00")
        .body(subscription(&user, "sub_1", "pri_max", "active", 1).to_string())
        .await
        .assert_unauthorized();
    assert_eq!(plan_of(&user).await, None);
}

#[laravel::test]
async fn a_payment_is_counted_once(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    let payment = json!({
        "event_type": "transaction.completed",
        "data": {
            "id": "txn_1", "subscription_id": "sub_1", "billed_at": "2026-12-26T10:00:00Z",
            "custom_data": { "buyer": paddle::buyer(user.id)? }, "items": [{ "price": { "id": "pri_plus" } }],
            "details": { "payout_totals": { "total": "2000", "tax": "300", "fee": "150" } },
        },
    });

    paddle_says(&app, &payment).await.assert_no_content();
    paddle_says(&app, &payment).await.assert_no_content();

    let row = db::query!("SELECT count(*) AS payments, sum(total_cents - tax_cents - fee_cents) AS kept FROM payments")
        .select_one()
        .await?
        .unwrap();
    assert_eq!(
        (row.try_get::<i64>("payments")?, row.try_get::<i64>("kept")?),
        (1, 1550)
    );
    Ok(())
}

#[laravel::test]
async fn money_that_goes_back_is_taken_from_the_profit(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    let totals = json!({ "total": "2000", "tax": "300", "fee": "150" });
    let payment = json!({
        "event_type": "transaction.completed",
        "data": {
            "id": "txn_1", "subscription_id": "sub_1", "billed_at": "2026-12-26T10:00:00Z",
            "custom_data": { "buyer": paddle::buyer(user.id)? }, "items": [{ "price": { "id": "pri_plus" } }],
            "details": { "payout_totals": totals },
        },
    });
    let refund = |id: &str, action: &str, status: &str, totals: Value| {
        json!({
            "event_type": "adjustment.updated",
            "data": { "id": id, "action": action, "status": status, "transaction_id": "txn_1", "payout_totals": totals,
                "created_at": "2026-12-27T10:00:00Z" },
        })
    };
    let kept = async || {
        profit::month("2026-12").await.map(|profit| {
            profit
                .lines
                .iter()
                .map(|line| line.received_nano - line.fee_nano)
                .sum::<i64>()
                / 10_000_000
        })
    };

    paddle_says(&app, &payment).await;
    assert_eq!(kept().await?, 1550);
    paddle_says(&app, &refund("adj_1", "refund", "pending_approval", totals.clone())).await;
    paddle_says(&app, &refund("adj_2", "credit", "approved", totals.clone())).await;
    assert_eq!(kept().await?, 1550);
    for _ in 0..2 {
        paddle_says(&app, &refund("adj_1", "refund", "approved", totals.clone())).await;
    }
    assert_eq!(kept().await?, 0);

    let mut disputed = totals.clone();
    disputed["chargeback_fee"] = json!({ "amount": "1500" });
    paddle_says(&app, &refund("adj_3", "chargeback", "approved", disputed)).await;
    assert_eq!(kept().await?, -1550 - 1500);
    Ok(())
}

/// A letter with a period in days from now.
fn renewed(user: &User, price: &str, status: &str, minute: i64, period: (i64, i64)) -> Value {
    let mut letter = subscription(user, "sub_1", price, status, 0);
    let at = |days: i64, minutes: i64| text_of(days * 24 * 60 + minutes);
    letter["occurred_at"] = json!(at(0, minute));
    letter["data"]["current_billing_period"] = json!({ "starts_at": at(period.0, 0), "ends_at": at(period.1, 0) });

    letter
}

/// This day at midnight and so many minutes, so that one period has the same start in every letter.
fn text_of(minutes: i64) -> String {
    let day = laravel::now().timestamp().as_second() / 86_400 * 86_400;

    laravel::time::Timestamp::from_second(day + minutes * 60)
        .unwrap()
        .to_string()
}

fn ms_of(days: i64) -> i64 {
    text_of(days * 24 * 60)
        .parse::<laravel::time::Timestamp>()
        .unwrap()
        .as_millisecond()
}

#[laravel::test]
async fn a_change_of_plan_gives_only_the_volume_that_is_paid_for(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    let inside = async || {
        plans::standing(user.id)
            .await
            .map(|standing| standing.inside_nano / 100_000_000)
    };

    paddle_says(&app, &renewed(&user, "pri_start", "active", 0, (-30, 10))).await;
    assert_eq!(inside().await?, 100);
    for _ in 0..2 {
        paddle_says(&app, &renewed(&user, "pri_max", "active", 0, (-30, 10))).await;
        assert_eq!(inside().await?, 100 + 900 / 4);
    }
    paddle_says(&app, &renewed(&user, "pri_start", "active", 0, (-30, 10))).await;
    assert_eq!(inside().await?, 100 + 900 / 4);

    paddle_says(&app, &renewed(&user, "pri_start", "active", 1, (10, 40))).await;
    assert_eq!(inside().await?, 100);
    Ok(())
}

#[laravel::test]
async fn an_unpaid_renewal_gives_no_new_volume(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;

    paddle_says(&app, &renewed(&user, "pri_plus", "active", 1, (-32, -1))).await;
    paddle_says(&app, &renewed(&user, "pri_plus", "past_due", 2, (-1, 30))).await;
    let standing = plans::standing(user.id).await?;
    assert_eq!((standing.since, standing.until), (ms_of(-32), Some(ms_of(-1))));

    paddle_says(&app, &renewed(&user, "pri_plus", "active", 3, (-1, 30))).await;
    assert_eq!(plans::standing(user.id).await?.since, ms_of(-1));
    // Paddle may name the new period before it says that nobody paid for it.
    paddle_says(&app, &renewed(&user, "pri_plus", "past_due", 4, (-1, 30))).await;
    let standing = plans::standing(user.id).await?;
    assert_eq!(standing.until, Some(ms_of(-1)));
    assert!(standing.since < ms_of(-1));
    Ok(())
}

#[laravel::test]
async fn a_smaller_plan_returns_no_money(_app: Application) -> laravel::Result<()> {
    price_plans().await;
    let api = client::fake().with(
        "https://sandbox-api.paddle.com/*",
        json!({ "data": { "id": "sub_unknown", "items": [] } }),
    );
    let now = plans::Subscription {
        plan_id: plans::find(2).await?.id,
        source: "paddle".to_owned(),
        state: "active".to_owned(),
        period_start: 0,
        period_end: 1,
        ends: false,
        outer_id: Some("sub_1".to_owned()),
        outer_customer: None,
        shift_nano: 0,
    };

    for (id, mode) in [(1, "do_not_bill"), (3, "prorated_immediately")] {
        payments::change(&now, &plans::find(id).await?).await?;
        api.assert_sent(|request| request.data()["proration_billing_mode"] == mode);
    }
    Ok(())
}

#[laravel::test]
async fn work_on_an_own_key_does_not_touch_the_plan(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    db::query!("UPDATE platform SET own_keys_open = true").update().await?;
    let _provider = client::fake().with(
        "https://api.openai.com/v1/models",
        json!({ "data": [{ "id": "gpt-5.5" }] }),
    );

    app.put("/settings/keys/openai")
        .acting_as(&user)
        .form([("key", "sk-own-0123456789")])
        .await
        .assert_redirect();
    let page = app.get("/settings/keys").acting_as(&user).await;
    page.assert_ok().assert_see("6789");
    assert!(!page.text().contains("sk-own"));

    let (id, now) = (user.id, now_ms());
    db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
           model_name, status, hold_nano, cost_nano, created_at)
         SELECT workspace_id, id, 'chat', 'own_key', 'text', 'openai', 'OpenAI', 'gpt-5.5', 'GPT-5.5', 'settled', 0, 5000,
           {now} FROM users WHERE id = {id}"
    )
    .insert()
    .await?;
    assert_eq!(plans::standing(id).await?.spent_nano, 0);
    Ok(())
}

#[laravel::test]
async fn paid_work_takes_its_cost_with_the_markup_from_the_plan(_app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let (id, seat) = (user.id, Seat::of(&user).await?);
    let key = laravel::crypt::encrypt_string("sk-or-test")?;
    db::query!(
        "INSERT INTO providers (kind, name, base_url, key_cipher, key_hint, created_at)
         VALUES ('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', {key}, '', 1)"
    )
    .insert()
    .await?;
    add_model("cheap-model", "chat").await;
    let provider = client::fake().with(
        "https://openrouter.ai/api/v1/chat/completions",
        json!({ "choices": [{ "message": { "annotations": [] } }], "usage": { "cost": 0.007 } }),
    );
    let work = charges::Work {
        user: &user,
        seat: &seat,
        chat_id: None,
        message_id: None,
        origin: "tool",
        kind: "search",
    };

    media::search(&work, "weather").await?;
    let standing = plans::standing(id).await?;
    assert_eq!((standing.spent_nano, standing.settled_nano), (21_000_000, 21_000_000));
    assert_eq!(reports::costs(Some(id), "").await?.ai_nano, 7_000_000);

    db::query!("UPDATE platform SET trial_nano = 21000000 + 29999999, own_keys_open = true")
        .update()
        .await?;
    assert!(media::search(&work, "weather").await.is_err());
    provider.assert_sent_count(1);

    db::query!(
        "INSERT INTO own_keys (user_id, kind, key_cipher, key_hint, created_at) VALUES ({id}, 'openrouter', {key}, '', 1)"
    )
    .insert()
    .await?;
    media::search(&work, "weather").await?;
    assert_eq!(plans::standing(id).await?.spent_nano, 21_000_000);
    assert_eq!(own_keys::month_cost(id).await?, 7_000_000);
    Ok(())
}

#[laravel::test]
async fn an_answer_takes_its_cost_with_the_markup_of_that_moment(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let first = start_chat(&app, &user, "Hi").await;
    let (cost, _) = bill(&settled(&app, &user, &first).await[1]).await;
    assert!(cost > 0);
    assert_eq!(plans::standing(user.id).await?.settled_nano, cost * 5 / 2);

    db::query!("UPDATE markups SET permille = 4000 WHERE kind = 'text'")
        .update()
        .await?;
    let second = start_chat(&app, &user, "Hi again").await;
    let (again, _) = bill(&settled(&app, &user, &second).await[1]).await;
    let standing = plans::standing(user.id).await?;
    assert_eq!(standing.settled_nano, cost * 5 / 2 + again * 4);

    let model = AiModel::pick(None).await?;
    let room = budgets::room(&user, &model, 4000).await?;
    assert_eq!(room.nano, (standing.inside_nano - standing.spent_nano) / 4);
    Ok(())
}

#[laravel::test]
async fn a_model_too_dear_for_what_is_left_asks_for_a_lighter_one(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let dear = add_model("dear-model", "chat").await;
    db::query!("UPDATE ai_models SET output_pico = 1000000000 WHERE id = {dear}")
        .update()
        .await?;
    let ask = async |model_id: Option<i64>| {
        app.post("/chats")
            .acting_as(&user)
            .json(json!({ "client_id": format!("client-{}", laravel::str::random(12)), "content": "Hi", "model_id": model_id }))
            .await
    };

    ask(Some(dear)).await.assert_status(409);
    ask(None).await.assert_successful();
    Ok(())
}

#[laravel::test]
async fn own_keys_are_hidden_and_unused_until_they_are_switched_on(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let id = user.id;
    let model_id = connect_model().await;
    let key = laravel::crypt::encrypt_string("sk-own-0123456789")?;
    db::query!(
        "INSERT INTO own_keys (user_id, kind, key_cipher, key_hint, created_at) VALUES ({id}, 'compatible', {key}, '6789', 1)"
    )
    .insert()
    .await?;

    app.get("/settings/keys").acting_as(&user).await.assert_not_found();
    app.put("/settings/keys")
        .acting_as(&user)
        .form([("stop_nano", "5")])
        .await
        .assert_not_found();
    app.put("/settings/keys/openai")
        .acting_as(&user)
        .form([("key", "sk-own-0123456789")])
        .await
        .assert_not_found();
    app.delete("/settings/keys/openai")
        .acting_as(&user)
        .await
        .assert_not_found();

    let model = AiModel::pick(Some(model_id)).await?;
    assert!(!own_keys::prefer(id, model.clone()).await?.on_own_key);
    assert!(!plans::standing(id).await?.own_keys);

    db::query!("UPDATE platform SET own_keys_open = true").update().await?;
    app.get("/settings/keys")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_see("6789");
    assert!(own_keys::prefer(id, model).await?.on_own_key);
    Ok(())
}

#[laravel::test]
async fn money_set_aside_limits_but_does_not_show(_app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let (id, now) = (user.id, now_ms());
    db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
           model_name, status, hold_nano, created_at)
         SELECT workspace_id, id, 'chat', 'platform_key', 'text', 'openai', 'OpenAI', 'gpt-5.5', 'GPT-5.5', 'sent',
           200000000, {now} FROM users WHERE id = {id}"
    )
    .insert()
    .await?;

    let standing = plans::standing(id).await?;
    assert_eq!((standing.percent(), standing.spent_nano), (0, 200_000_000));

    db::query!("UPDATE usage_calls SET created_at = 1, origin = 'voice'")
        .update()
        .await?;
    charges::release_abandoned().await?;
    assert_eq!(plans::standing(id).await?.spent_nano, 0);
    assert_eq!(reports::costs(Some(id), "1970-01").await?.ai_nano, 200_000_000);
    Ok(())
}

#[laravel::test]
async fn a_loop_above_the_plan_does_not_start(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    db::query!("UPDATE platform SET trial_loops = 0").update().await?;
    let id = user.id;

    assert!(plans::check_loops(id, None).await.is_err());
    plans::give(id, &plans::all().await?[0]).await?;
    assert!(plans::check_loops(id, None).await.is_ok());
    plans::take_back(id).await?;
    assert!(plans::check_loops(id, None).await.is_err());
    app.get("/plans").acting_as(&user).await.assert_ok();
    Ok(())
}

#[laravel::test]
async fn plans_promise_as_many_answers_as_real_chats_take(_app: Application) -> laravel::Result<()> {
    connect_model().await;

    let answers: Vec<_> = plans::cards().await?.iter().map(|plan| plan.answers).collect();
    assert_eq!(answers, [300, 610, 1500, 3000]);
    Ok(())
}

#[laravel::test]
async fn our_count_stands_beside_the_count_of_the_reseller(_app: Application) -> laravel::Result<()> {
    let (id, now) = (person("ann@example.com").await.id, now_ms());
    db::query!(
        "INSERT INTO providers (kind, name, base_url, key_hint, created_at)
         VALUES ('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', '', 1)"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
           model_name, status, hold_nano, cost_nano, created_at, finished_at)
         SELECT u.workspace_id, u.id, 'chat', c.funding, 'text', 'openrouter', 'OpenRouter', 'm', 'M', 'settled', 0, c.cost,
           c.finished, c.finished
         FROM users u, (SELECT 'platform_key' AS funding, 700 AS cost, {now} - 500 AS finished
           UNION ALL SELECT 'own_key', 50, {now} - 500
           UNION ALL SELECT 'platform_key', 9, {now} - 5000) c
         WHERE u.id = {id}"
    )
    .insert()
    .await?;
    let count = async |used: i64, ago: i64| {
        db::query!(
            "INSERT INTO provider_counts (provider_id, counted_at, used_nano)
             SELECT id, {now} - {ago}, {used} FROM providers"
        )
        .insert()
        .await
    };

    count(1_000, 1_000).await?;
    assert!(stats::overview().await?.counts.is_none());
    count(1_800, 0).await?;
    let counts = stats::overview().await?.counts.unwrap();
    assert_eq!((counts.theirs_nano, counts.ours_nano), (800, 700));
    Ok(())
}

#[laravel::test]
async fn hidden_plans_are_only_given_by_hand(app: Application) -> laravel::Result<()> {
    let user = person("private@example.com").await;
    price_plans().await;
    db::query!("UPDATE plans SET hidden=true WHERE id=1").update().await?;
    assert!(!plans::cards().await?.iter().any(|p| p.id == 1));
    paddle_says(&app, &subscription(&user, "sub_private", "pri_start", "active", 1))
        .await
        .assert_status(409);
    let payment = json!({"event_type":"transaction.completed","data":{"id":"txn_hidden","subscription_id":"sub_private",
        "custom_data":{"buyer":paddle::buyer(user.id)?},"items":[{"price":{"id":"pri_start"}}]}});
    paddle_says(&app, &payment).await.assert_status(409);
    assert_eq!(
        db::query!("SELECT count(*) FROM payments").scalar::<i64>().await?,
        Some(0)
    );
    assert_eq!(plan_of(&user).await, None);
    plans::give(user.id, &plans::find(1).await?).await?;
    assert_eq!(plan_of(&user).await.as_deref(), Some("Start"));
    Ok(())
}

#[laravel::test]
async fn computers_require_a_plan_an_enabled_provider_and_remaining_time(app: Application) -> laravel::Result<()> {
    let user = person("computer@example.com").await;
    let id = user.id;
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(403);
    db::query!("UPDATE plans SET computer_hours=1 WHERE id=1")
        .update()
        .await?;
    plans::give(id, &plans::find(1).await?).await?;
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(403);
    let sealed = laravel::crypt::encrypt_string("test-token")?;
    db::query!("UPDATE platform SET computers_enabled=true, sprites_token={sealed}")
        .update()
        .await?;
    let now = now_ms();
    db::query!("INSERT INTO computer_runs(user_id,started_at,seconds) VALUES ({id},{now},3600)")
        .insert()
        .await?;
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(409);
    Ok(())
}

#[laravel::test]
async fn interrupted_commands_retry_shutdown_and_keep_the_usage_link(_app: Application) -> laravel::Result<()> {
    let id = person("retry-stop@example.com").await.id;
    let token = laravel::crypt::encrypt_string("run-token")?;
    let usage = laravel::crypt::encrypt_string("usage-token")?;
    db::query!("UPDATE platform SET sprites_token={token},sprites_usage_token={usage}")
        .update()
        .await?;
    db::query!(
        "INSERT INTO computer_runs(user_id,started_at,seconds,sprite,pending) VALUES ({id},1,60,'chat-old',true)"
    )
    .insert()
    .await?;
    let api = client::fake()
        .with("https://api.sprites.dev/v1/sprites/chat-old/stop",client::sequence().push(503).push(200))
        .with("https://api.sprites.dev/v1/usage*",json!({"partial":false,"usage":[{"sprite_ref":"default/chat-old","cpu_time_sec":3600,"reserved_memory_byte_sec":0}]}));
    for _ in 0..3 {
        app::actions::computers::stop_abandoned().await?;
    }
    api.assert_sent_count(2);
    assert_eq!(
        db::query!("SELECT seconds FROM computer_runs WHERE user_id={id} AND pending=false")
            .scalar::<i64>()
            .await?,
        Some(60)
    );
    assert_eq!(reports::costs(Some(id), "").await?.machines.unwrap().nano, 38_500_000);
    api.assert_sent(|r| r.url().contains("/usage?") && r.has_header("Authorization", "Bearer usage-token"));
    Ok(())
}

#[laravel::test]
async fn project_costs_include_only_linked_sprites_and_project_keys(_app: Application) -> laravel::Result<()> {
    let (id, now) = (person("costs@example.com").await.id, now_ms());
    let other = person("other-costs@example.com").await.id;
    let token = laravel::crypt::encrypt_string("test-token")?;
    db::query!("UPDATE platform SET sprites_token={token}").update().await?;
    db::query!("UPDATE users SET computer_name='chat-one' WHERE id={id}")
        .update()
        .await?;
    db::query!("UPDATE users SET computer_name='chat-two' WHERE id={other}")
        .update()
        .await?;
    db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
           model_name, status, hold_nano, cost_nano, created_at, finished_at)
         SELECT u.workspace_id, u.id, 'chat', c.funding, 'text', 'openrouter', 'OpenRouter', 'm', 'M', 'settled', 0,
           500, {now}, {now} FROM users u,
           (SELECT 'platform_key' AS funding UNION ALL SELECT 'own_key') c WHERE u.id IN ({id},{other})"
    ).insert().await?;
    let api = client::fake().with(
        "https://api.sprites.dev/v1/usage*",
        client::sequence()
            .push(json!({"partial":true,"usage":[
                {"sprite_ref":"default/chat-one","cpu_time_sec":3600,"reserved_memory_byte_sec":3_865_470_566_400_i64,
                 "hot_storage_byte_sec":3_865_470_566_400_i64,"storage_byte_sec":3_865_470_566_400_i64},
                {"sprite_ref":"default/chat-two","cpu_time_sec":3600,"reserved_memory_byte_sec":0},
                {"sprite_ref":"default/other","cpu_time_sec":3600,"reserved_memory_byte_sec":0}
            ]}))
            .push(json!({"partial":false,"usage":[
                {"sprite_ref":"default/chat-one","cpu_time_sec":3600,"reserved_memory_byte_sec":0},
                {"sprite_ref":"default/chat-two","cpu_time_sec":3600,"reserved_memory_byte_sec":0}
            ]}))
            .push(403),
    );
    let all = reports::costs(None, "").await?;
    assert_eq!(all.ai_nano, 1000);
    let machines = all.machines.unwrap();
    assert_eq!(machines.nano, 99_585_000);
    assert!(machines.partial);
    let one = reports::costs(Some(id), "").await?;
    assert_eq!(one.ai_nano, 500);
    assert_eq!(one.machines.unwrap().nano, 38_500_000);
    let missing = reports::costs(Some(id), "2025-01").await?;
    assert!(missing.machines.is_none());
    assert_eq!(missing.ai_nano, 0);
    api.assert_sent(|r| r.url().contains("group_by=sprite") && r.url().contains("2025-02-01"));
    Ok(())
}

#[laravel::test]
async fn computer_reuses_the_same_private_sprite(app: Application) -> laravel::Result<()> {
    let user = person("persistent@example.com").await;
    let id = user.id;
    let sealed = laravel::crypt::encrypt_string("test-token")?;
    db::query!("UPDATE platform SET computers_enabled=true, sprites_token={sealed}")
        .update()
        .await?;
    db::query!("UPDATE plans SET computer_hours=2 WHERE id=1")
        .update()
        .await?;
    plans::give(id, &plans::find(1).await?).await?;
    let api = client::fake()
        .with(
            "https://api.sprites.dev/v1/sprites/*/exec*",
            client::sequence()
                .push("\x01c2F2\x01ZWQgZmlsZQ==\x03\x07")
                .push("\x01c2F2\x01ZWQgZmlsZQ==\x03\x07")
                .push(504),
        )
        .with(
            "https://api.sprites.dev/v1/sprites",
            json!({"url_settings":{"auth":"sprite"}}),
        )
        .with("https://api.sprites.dev/v1/sprites/*/stop", 200)
        .with(
            "https://api.sprites.dev/v1/sprites/*",
            client::sequence()
                .push(404)
                .push(json!({"url_settings":{"auth":"sprite"}}))
                .push(json!({"url_settings":{"auth":"public"}}))
                .push(403)
                .push(json!({"url_settings":{"auth":"sprite"}})),
        );
    let mut names = Vec::new();
    for _ in 0..2 {
        app.post("/computer")
            .acting_as(&user)
            .json(json!({"command":"pwd"}))
            .await
            .assert_ok()
            .assert_see("saved file")
            .assert_see("[exit 7]");
        names.push(
            db::query!("SELECT computer_name FROM users WHERE id={id}")
                .scalar::<String>()
                .await?
                .unwrap(),
        );
    }
    assert_eq!(names[0], names[1]);
    api.assert_sent(|r| r.url() == "https://api.sprites.dev/v1/sprites" && r.data() == json!({"name":names[0]}));
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(502)
        .assert_see("Fly Sprite must be private");
    api.assert_sent_count(8);
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(502)
        .assert_see("Fly Sprites lookup failed (HTTP 403)");
    api.assert_sent_count(9);
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(502)
        .assert_see("Fly Sprites command failed (HTTP 504)");
    api.assert_sent_count(12);
    api.assert_sent(|r| r.url().ends_with("/stop") && r.data()["cold"] == true);
    assert_eq!(
        db::query!("SELECT count(*) FROM computer_runs WHERE user_id={id} AND seconds=0 AND pending=false")
            .scalar::<i64>()
            .await?,
        Some(2)
    );
    let (calls, dearest) = db::query!(
        "SELECT count(*), max(cost_nano) FROM usage_calls WHERE user_id={id} AND kind='computer' AND status='settled'"
    )
    .select_one_as::<(i64, i64)>()
    .await?
    .unwrap();
    assert!(calls == 3 && dearest > 0);
    let standing = plans::standing(id).await?;
    let work = &profit::month("").await?.works[0];
    assert_eq!(standing.settled_nano, work.nano * 2);
    assert_eq!((work.kind.as_str(), work.quantity), ("computer", 3));
    assert!(reports::month(None, None, "").await?.lines.is_empty());
    db::query!("UPDATE plans SET inside_nano=1 WHERE id=1").update().await?;
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(402);
    api.assert_sent_count(12);
    api.assert_sent(|r| r.url().contains("/exec?") && r.url().contains("stdin=true") && !r.url().contains("pwd"));
    Ok(())
}

#[laravel::test]
async fn only_closing_an_account_removes_its_computer(_app: Application) -> laravel::Result<()> {
    let user = person("closed-computer@example.com").await;
    let id = user.id;
    let sealed = laravel::crypt::encrypt_string("test-token")?;
    db::query!("UPDATE platform SET sprites_token={sealed}")
        .update()
        .await?;
    db::query!("UPDATE users SET computer_name='chat-closed' WHERE id={id}")
        .update()
        .await?;
    let api = client::fake().with("https://api.sprites.dev/v1/sprites/chat-closed", 204);
    app::actions::computers::remove_closed().await?;
    api.assert_sent_count(0);
    accounts::close(user).await?;
    app::actions::computers::remove_closed().await?;
    app::actions::computers::remove_closed().await?;
    api.assert_sent_count(1);
    Ok(())
}

#[laravel::test]
async fn paddle_opens_its_window_only_for_a_plan_with_a_price(app: Application) {
    let user = person("ann@example.com").await;
    let pay = async || {
        app.post("/plan/checkout")
            .acting_as(&user)
            .json(json!({ "plan_id": 2 }))
            .await
    };

    pay().await.assert_not_found();
    price_plans().await;
    let answer: Value = serde_json::from_str(&pay().await.assert_ok().text()).unwrap();
    assert_eq!(
        (&answer["way"], &answer["price"]),
        (&json!("window"), &json!("pri_plus"))
    );

    // Who pays already moves to another plan instead of buying a second one.
    paddle_says(&app, &subscription(&user, "sub_1", "pri_start", "active", 1)).await;
    pay().await.assert_status(409);
}

#[laravel::test]
async fn a_plan_that_stopped_for_lack_of_payment_is_not_bought_twice(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    paddle_says(&app, &renewed(&user, "pri_plus", "past_due", 1, (-40, -10))).await;
    assert_eq!(plan_of(&user).await, None);

    app.get("/plans")
        .acting_as(&user)
        .await
        .assert_redirect_to("/settings/plan");
    app.get("/settings/plan")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("paid_by", "Paddle")
        .equals("lapsed", true);

    let mut canceled = renewed(&user, "pri_plus", "canceled", 2, (-40, -10))["data"].clone();
    canceled["updated_at"] = json!(text_of(3));
    let api = client::fake().with(
        "https://sandbox-api.paddle.com/subscriptions/sub_1/cancel",
        json!({ "data": canceled }),
    );
    app.post("/plan/end").acting_as(&user).await.assert_redirect();
    api.assert_sent(|request| request.data()["effective_from"] == "immediately");
    app.get("/plans").acting_as(&user).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_subscriber_on_the_old_price_of_a_plan_keeps_it(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    price_plans().await;
    paddle_says(&app, &renewed(&user, "pri_plus", "active", 1, (-32, -2))).await;
    db::query!("UPDATE plans SET paddle_price = 'pri_plus_new' WHERE name = 'Plus'")
        .update()
        .await?;

    paddle_says(&app, &renewed(&user, "pri_plus", "active", 2, (-2, 28)))
        .await
        .assert_no_content();

    let standing = plans::standing(user.id).await?;
    assert_eq!(standing.plan.map(|plan| plan.name).as_deref(), Some("Plus"));
    assert_eq!(standing.until, Some(ms_of(28)));
    Ok(())
}
