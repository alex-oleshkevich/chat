use crate::support::{admin_id, person};
use app::actions::{admins, catalog};
use app::models::AiModel;
use laravel::db;
use laravel::http::client;
use laravel::testing::prelude::*;
use serde_json::Value;

const PASSWORD: &str = "a very long password";

#[laravel::test]
#[ignore = "Requires a temporary, single-Sprite token and incurs charges"]
async fn live_sprite_round_trip(app: Application) -> laravel::Result<()> {
    use futures_util::FutureExt;
    let name = std::env::var("CHAT_TEST_SPRITE").unwrap();
    assert!(name.starts_with("chat-test-") && name.len() == 22 && name[10..].bytes().all(|b| b.is_ascii_hexdigit()));
    let token = std::env::var("CHAT_TEST_SPRITE_TOKEN").unwrap();
    let url = format!("https://api.sprites.dev/v1/sprites/{name}");
    assert_eq!(client::get(&url).token(&token).await?.status().as_u16(), 404);
    let result = std::panic::AssertUnwindSafe(exercise_sprite(app, &name, &url, &token))
        .catch_unwind()
        .await;
    if !matches!(result, Ok(Ok(()))) {
        let response = client::delete(&url).token(&token).await?;
        if response.status().as_u16() != 404 {
            response.ensure_successful()?;
        }
    }
    match result {
        Ok(outcome) => outcome,
        Err(panic) => std::panic::resume_unwind(panic),
    }
}

async fn exercise_sprite(app: Application, name: &str, url: &str, token: &str) -> laravel::Result<()> {
    use app::actions::{accounts, computers, plans, reports};
    hired(&app, "operator@example.com").await;
    let session = json!({"admin": [admin_id().await, 2, i64::MAX]});
    let user = person("customer@example.com").await;
    let id = user.id;
    app.post("/computer")
        .acting_as(&user)
        .json(json!({"command":"pwd"}))
        .await
        .assert_status(403);
    app.put("/admin/computers")
        .with_session(session.clone())
        .json(json!({"enabled":true,"token":token}))
        .await
        .assert_redirect();
    db::query!("UPDATE users SET computer_name={name} WHERE id={id}")
        .update()
        .await?;
    db::query!("UPDATE plans SET computer_hours=1 WHERE id=1")
        .update()
        .await?;
    app.put(format!("/admin/accounts/{id}/plan"))
        .with_session(session)
        .json(json!({"plan_id":1}))
        .await
        .assert_redirect();
    assert_eq!(computers::hours(&plans::standing(id).await?), 1);
    eprintln!("LIVE plan");
    let first = app
        .post("/computer")
        .acting_as(&user)
        .json(json!({"command":"printf saved > ~/proof && sync && printf written"}))
        .await
        .assert_ok()
        .json();
    assert_eq!(first.as_str().unwrap().trim(), "written\n[exit 0]");
    eprintln!("LIVE write");
    for i in 0..15 {
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        let state: serde_json::Value = client::get(url).token(token).await?.ensure_successful()?.json()?;
        if state["status"] == "cold" {
            break;
        }
        assert!(i < 14);
    }
    eprintln!("LIVE cold");
    let second = app
        .post("/computer")
        .acting_as(&user)
        .json(json!({"command":"printf %s \"$(< ~/proof)\"; exit 7"}))
        .await
        .assert_ok()
        .json();
    assert_eq!(second.as_str().unwrap().trim(), "saved\n[exit 7]");
    eprintln!("LIVE read");
    let large = app
        .post("/computer")
        .acting_as(&user)
        .json(json!({"command":"seq 1 200000 && touch ~/complete"}))
        .await
        .assert_ok()
        .json();
    assert!(large.as_str().unwrap().ends_with("[output truncated]\n[exit 0]\n"));
    eprintln!("LIVE large");
    let seconds = db::query!("SELECT sum(seconds) FROM computer_runs WHERE user_id={id}")
        .scalar::<i64>()
        .await?
        .unwrap();
    assert!((3..=180).contains(&seconds));
    let usage = reports::costs(Some(id), "").await?.machines;
    eprintln!("LIVE seconds={seconds} usage={:?}", usage.map(|m| (m.nano, m.partial)));
    accounts::close(user).await?;
    computers::remove_closed().await?;
    for _ in 0..15 {
        let response = client::get(url).token(token).await?;
        if response.status().as_u16() == 404 {
            eprintln!("LIVE deleted");
            return Ok(());
        }
        response.ensure_successful()?;
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
    panic!("Fly did not finish deleting the test Sprite");
}

fn path_of(link: &str) -> String {
    let path = link.split_once("/admin").unwrap().1;

    format!("/admin{path}")
}

pub async fn hired(app: &Application, email: &str) -> String {
    let link = path_of(&admins::invite(email, "Rita").await.unwrap());
    app.post(&link)
        .form([("password", PASSWORD)])
        .await
        .assert_redirect_to("/admin");

    link
}

#[laravel::test]
async fn a_customer_account_does_not_open_the_admin_area(app: Application) {
    let user = person("ann@example.com").await;

    for path in [
        "/admin",
        "/admin/models",
        "/admin/accounts",
        "/admin/staff",
        "/admin/cards",
    ] {
        app.get(path).await.assert_redirect_to("/admin/login");
        app.get(path).acting_as(&user).await.assert_redirect_to("/admin/login");
    }
    app.post("/admin/login")
        .form([("email", "ann@example.com"), ("password", PASSWORD)])
        .await
        .assert_invalid(&["email"]);
}

#[laravel::test]
async fn the_link_to_choose_a_password_works_once(app: Application) {
    let link = hired(&app, "rita@example.com").await;

    app.get(&link).await.assert_not_found();
    app.post(&link)
        .form([("password", "another long password")])
        .await
        .assert_not_found();
}

#[laravel::test]
async fn an_admin_signs_in_and_loses_access_when_it_is_closed(app: Application) {
    hired(&app, "rita@example.com").await;

    app.post("/admin/login")
        .form([("email", "rita@example.com"), ("password", "wrong password")])
        .await
        .assert_invalid(&["email"]);
    let entered = app
        .post("/admin/login")
        .form([("email", "Rita@example.com"), ("password", PASSWORD)])
        .await;
    entered.assert_redirect_to("/admin");

    db::query!("UPDATE admins SET disabled_at = 1").update().await.unwrap();
    app.post("/admin/login")
        .form([("email", "rita@example.com"), ("password", PASSWORD)])
        .await
        .assert_invalid(&["email"]);
}

#[laravel::test]
async fn a_model_sold_by_its_maker_needs_a_price(app: Application) {
    hired(&app, "rita@example.com").await;
    let provider_id = db::query!(
        "INSERT INTO providers (kind, name, base_url, key_hint, created_at)
         VALUES ('xai', 'xAI', 'https://api.x.ai/v1', '', 1) RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap();
    let model = |price: i64| {
        json!({
            "provider_id": provider_id, "slug": "grok", "name": "Grok", "input_pico": price, "output_pico": price,
            "cache_read_pico": 0, "cache_write_pico": 0, "long_multiplier": 1, "purpose": "chat",
            "sees_images": false, "uses_tools": true,
        })
    };
    let shift = json!({ "admin": [admin_id().await, 2, i64::MAX] });
    let add = async |price| {
        app.post("/admin/models")
            .with_session(shift.clone())
            .json(model(price))
            .await
    };

    add(0).await.assert_unprocessable();
    assert_eq!(
        db::query!("SELECT count(*) FROM ai_models")
            .scalar::<i64>()
            .await
            .unwrap(),
        Some(0)
    );
    add(1_000_000).await;
    assert_eq!(
        db::query!("SELECT count(*) FROM ai_models")
            .scalar::<i64>()
            .await
            .unwrap(),
        Some(1)
    );
}

#[laravel::test]
async fn an_admin_changes_the_trial(app: Application) {
    hired(&app, "rita@example.com").await;
    db::query!("UPDATE plans SET bepaid_cents = 6000 WHERE id = 2")
        .update()
        .await
        .unwrap();
    let mut plans = serde_json::to_value(app::actions::plans::all().await.unwrap()).unwrap();
    assert_eq!(plans[1]["price_cents"], 2000);
    plans[1]["price_cents"] = json!(2200);
    app.put("/admin/plans")
        .with_session(json!({ "admin": [admin_id().await, 2, i64::MAX] }))
        .json(json!({
            "currency": "USD", "plans": plans, "markups": [{ "kind": "video", "permille": 1800 }], "trial_nano": 0, "trial_files_bytes": 1, "trial_loops": 1, "free_answers": 5, "own_keys_open": true,
            "own_files_bytes": 1, "own_loops": 1, "model_fee_permille": 55, "vat_permille": 200, "disk_gb_nano": 80_000_000, "computer_hour_nano": 550_000_000, "rate_permille": 0, "card_fee_permille": 24,
        }))
        .await
        .assert_valid(&["plans", "trial_nano"]);
    let trial = db::query!("SELECT trial_nano FROM platform")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(trial, Some(0));
    assert_eq!(app::actions::plans::find(2).await.unwrap().price_cents, 2200);
    assert_eq!(
        db::query!("SELECT bepaid_cents FROM plans WHERE id = 2")
            .scalar::<i64>()
            .await
            .unwrap(),
        Some(6000)
    );
    let video = db::query!("SELECT permille FROM markups WHERE kind = 'video'")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(video, Some(1800));
}

#[laravel::test]
async fn a_plan_that_loses_money_is_only_for_gifts(app: Application) -> laravel::Result<()> {
    hired(&app, "rita@example.com").await;
    let mut plan = serde_json::to_value(app::actions::plans::find(1).await?)?;
    plan["inside_nano"] = json!(20_000_000_000_i64);
    let save = async |plan: &Value| {
        app.put("/admin/plans")
            .with_session(json!({ "admin": [admin_id().await, 2, i64::MAX] }))
            .json(json!({
                "currency": "USD", "plans": [plan], "markups": [], "trial_nano": 0, "trial_files_bytes": 1, "trial_loops": 1, "free_answers": 5, "own_keys_open": false,
                "own_files_bytes": 1, "own_loops": 1, "model_fee_permille": 55, "vat_permille": 200,
                "disk_gb_nano": 80_000_000, "computer_hour_nano": 550_000_000, "rate_permille": 0, "card_fee_permille": 24,
            }))
            .await
    };

    save(&plan).await.assert_status(422);
    assert_eq!(app::actions::plans::find(1).await?.inside_nano, 10_000_000_000);
    plan["hidden"] = json!(true);
    save(&plan).await.assert_redirect();
    assert_eq!(app::actions::plans::find(1).await?.inside_nano, 20_000_000_000);
    Ok(())
}

#[laravel::test]
async fn monthly_bills_hold_until_they_change(app: Application) -> laravel::Result<()> {
    hired(&app, "rita@example.com").await;
    let save = async |month: &str, cents: i64| {
        app.put("/admin/profit/bills")
            .with_session(json!({ "admin": [admin_id().await, 2, i64::MAX] }))
            .json(json!({ "month": month, "bills": [{ "name": "Server", "cents": cents }] }))
            .await
            .assert_redirect();
    };
    save("2026-01", 1500).await;
    save("2026-03", 2500).await;

    for (month, bills) in [("2025-12", vec![]), ("2026-02", vec![1500]), ("2026-04", vec![2500])] {
        let saved: Vec<i64> = app::actions::profit::month(month)
            .await?
            .bills
            .iter()
            .map(|bill| bill.cents)
            .collect();
        assert_eq!(saved, bills, "{month}");
    }
    Ok(())
}

#[laravel::test]
async fn people_get_what_the_admin_opens_from_the_list_of_the_reseller(app: Application) -> laravel::Result<()> {
    hired(&app, "rita@example.com").await;
    let session = json!({ "admin": [admin_id().await, 2, i64::MAX] });
    let sold = |slug: &str, name: &str, price: &str| {
        json!({ "id": slug, "name": name, "context_length": 128_000, "pricing": { "prompt": price, "completion": price },
            "architecture": { "input_modalities": ["text"], "output_modalities": ["text"] } })
    };
    let listing = json!({ "data": [
        sold("acme/small", "Acme: Small", "0.000001"),
        sold("acme/large", "Acme: Large", "0.00001"),
        sold("acme/small:free", "Acme: Small (free)", "0"),
    ] });
    let cost = json!({ "text": { "input": { "price": 2 }, "output": { "price": 2 } } });
    let prices = json!({ "models": { "acme/small": { "cost": cost } } });
    let _api = client::fake()
        .with("https://openrouter.ai/api/v1/models*", listing)
        .with("https://openrouter.ai/api/v1/*", json!({ "data": {} }))
        .with("https://models.dev/*", prices);
    let names = async || {
        AiModel::for_chat(None)
            .await
            .map(|models| models.into_iter().map(|model| model.name).collect::<Vec<_>>())
    };

    app.post("/admin/providers")
        .with_session(session.clone())
        .json(json!({ "kind": "openrouter", "key": "sk-or-test" }))
        .await
        .assert_redirect();
    assert!(names().await?.is_empty());
    assert!(AiModel::pick(None).await.is_err());
    let offered: Vec<(String, bool)> = AiModel::all()
        .await?
        .into_iter()
        .map(|model| (model.slug, model.featured))
        .collect();
    assert_eq!(
        offered,
        [("acme/large".to_owned(), false), ("acme/small".to_owned(), false)]
    );
    let costs = db::query!("SELECT input_pico FROM ai_models ORDER BY slug")
        .select_as::<i64>()
        .await?;
    assert_eq!(
        costs,
        [10_000_000, 2_000_000],
        "the one models.dev does not know keeps the price of the reseller"
    );

    let [large, small]: [i64; 2] = db::query!("SELECT id FROM ai_models ORDER BY slug")
        .select_as::<i64>()
        .await?
        .try_into()
        .unwrap();
    let switch = async |id: i64, open: bool| {
        app.put(format!("/admin/models/{id}/open"))
            .with_session(session.clone())
            .json(json!({ "open": open }))
            .await
    };
    switch(small, true).await.assert_redirect();
    switch(large, true).await.assert_redirect();
    let models = AiModel::for_chat(None).await?;
    assert_eq!((models[0].name.as_str(), models[0].weight), ("Small", 1.0));
    assert_eq!((models[1].maker.as_str(), models[1].weight), ("acme", 5.0));
    assert_eq!(AiModel::pick(None).await?.id, small);

    switch(small, false).await.assert_status(422);
    switch(large, false).await.assert_redirect();
    catalog::check_all().await?;
    assert_eq!(names().await?, ["Small"]);
    assert!(AiModel::pick(Some(large)).await.is_err());
    app.put(format!("/admin/models/{large}/open"))
        .json(json!({ "open": true }))
        .await
        .assert_redirect();
    assert_eq!(names().await?, ["Small"], "a stranger opens nothing");

    app.delete(format!("/admin/models/{large}"))
        .with_session(session)
        .await
        .assert_redirect();
    catalog::check_all().await?;
    assert_eq!(AiModel::all().await?.len(), 1);
    Ok(())
}

#[laravel::test]
async fn an_admin_creates_and_assigns_a_private_plan(app: Application) -> laravel::Result<()> {
    hired(&app, "operator@example.com").await;
    let user = person("customer@example.com").await;
    let session = json!({"admin": [admin_id().await, 2, i64::MAX]});
    let mut plan = serde_json::to_value(app::actions::plans::find(1).await?)?;
    plan["id"] = json!(0);
    plan["name"] = json!("Studio");
    plan["hidden"] = json!(true);
    app.put("/admin/plans")
        .with_session(session.clone())
        .json(json!({
            "currency":"USD","plans":[plan],"markups":[],"trial_nano":0,"trial_files_bytes":1,"trial_loops":1,"free_answers":5,"own_keys_open":true,
            "own_files_bytes":1,"own_loops":1,"model_fee_permille":55,"vat_permille":200,"disk_gb_nano":80_000_000,"computer_hour_nano":550_000_000, "rate_permille": 0, "card_fee_permille": 24
        }))
        .await
        .assert_redirect();
    let plan_id = db::query!("SELECT id FROM plans WHERE name='Studio' AND hidden")
        .scalar::<i64>()
        .await?
        .unwrap();
    let path = format!("/admin/accounts/{}", user.id);
    app.put(&path)
        .with_session(session.clone())
        .json(json!({"name":"Мария","blocked":false}))
        .await
        .assert_redirect();
    app.put(format!("{path}/plan"))
        .with_session(session.clone())
        .json(json!({"plan_id":plan_id}))
        .await
        .assert_redirect();
    app.get(format!("/admin/accounts?q={}&sort=calls", user.id))
        .with_session(session.clone())
        .await
        .assert_ok()
        .assert_see("Studio")
        .assert_see("Мария");
    app.get("/admin/accounts?q=%D0%BC%D0%B0%D1%80")
        .with_session(session.clone())
        .await
        .assert_ok()
        .assert_see("Studio");
    app.get(&path)
        .with_session(session)
        .await
        .assert_ok()
        .assert_see("Studio");
    Ok(())
}
