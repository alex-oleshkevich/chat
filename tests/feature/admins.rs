use crate::support::person;
use app::actions::admins;
use laravel::db;
use laravel::testing::prelude::*;

const PASSWORD: &str = "a very long password";

fn path_of(link: &str) -> String {
    let path = link.split_once("/admin").unwrap().1;

    format!("/admin{path}")
}

async fn hired(app: &Application, email: &str) -> String {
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

    for path in ["/admin", "/admin/models", "/admin/accounts", "/admin/staff"] {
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
    let shift = json!({ "admin": [1, 2, i64::MAX] });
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
    let plans = serde_json::to_value(app::actions::plans::all().await.unwrap()).unwrap();
    app.put("/admin/plans")
        .with_session(json!({ "admin": [1, 2, i64::MAX] }))
        .json(json!({
            "plans": plans, "trial_nano": 0, "trial_files_bytes": 1, "trial_loops": 1, "own_keys_open": true,
            "own_files_bytes": 1, "own_loops": 1, "model_fee_permille": 55,
        }))
        .await
        .assert_valid(&["plans", "trial_nano"]);
    let trial = db::query!("SELECT trial_nano FROM platform")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(trial, Some(0));
}

#[laravel::test]
async fn an_admin_creates_and_assigns_a_private_plan(app: Application) -> laravel::Result<()> {
    hired(&app, "operator@example.com").await;
    let user = person("customer@example.com").await;
    let session = json!({"admin":[1,2,i64::MAX]});
    let mut plan = serde_json::to_value(app::actions::plans::find(1).await?)?;
    plan["id"] = json!(0);
    plan["name"] = json!("Studio");
    plan["hidden"] = json!(true);
    app.put("/admin/plans")
        .with_session(session.clone())
        .json(json!({
            "plans":[plan],"trial_nano":0,"trial_files_bytes":1,"trial_loops":1,"own_keys_open":true,
            "own_files_bytes":1,"own_loops":1,"model_fee_permille":55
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
    app.put(&format!("{path}/plan"))
        .with_session(session.clone())
        .json(json!({"plan_id":plan_id}))
        .await
        .assert_redirect();
    app.get(&format!("/admin/accounts?q={}&sort=calls", user.id))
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
