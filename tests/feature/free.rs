use crate::support::{add_model, connect_model, person, settled, start_chat};
use app::actions::{budgets, charges, free, meanings};
use app::models::{AiModel, User};
use laravel::db;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

const TRIAL: i64 = 1_000_000_000;

async fn trial(nano: i64) {
    db::query!("UPDATE platform SET trial_nano = {nano}")
        .update()
        .await
        .unwrap();
}

/// Someone with a used-up trial who agreed to the free model.
async fn guest_of_gemma() -> (User, i64) {
    let user = person("ann@example.com").await;
    let chosen = connect_model().await;
    let gemma = free_model("gemma").await;
    db::query!("INSERT INTO model_roles (role, model_id) VALUES ('fast', {chosen}), ('free', {gemma})")
        .insert()
        .await
        .unwrap();
    free::agree(user.id, true).await.unwrap();
    trial(0).await;

    (user, gemma)
}

async fn free_model(slug: &str) -> i64 {
    let id = add_model(slug, "chat").await;
    db::query!(
        "UPDATE ai_models SET input_pico = 0, output_pico = 0, cache_read_pico = 0, cache_write_pico = 0 WHERE id = {id}"
    )
    .update()
    .await
    .unwrap();

    id
}

async fn begin(app: &Application, user: &User, text: &str) -> String {
    let chat: Value = app
        .post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{text}"), "content": text, "free": true }))
        .await
        .assert_ok()
        .json();

    chat["uid"].as_str().unwrap().to_owned()
}

async fn go_on(app: &Application, user: &User, uid: &str, text: &str, free: bool) -> TestResponse {
    app.post(format!("/c/{uid}/messages"))
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{text}"), "content": text, "free": free }))
        .await
}

macro_rules! count {
    ($sql:literal) => {
        db::query!($sql).scalar::<i64>().await.unwrap().unwrap()
    };
}

#[laravel::test]
async fn a_chat_goes_on_for_free_and_comes_back_to_the_chosen_model(app: Application) {
    let (user, _) = guest_of_gemma().await;
    trial(TRIAL).await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;

    trial(0).await;
    go_on(&app, &user, &uid, "And now?", false).await.assert_status(402);
    go_on(&app, &user, &uid, "And now?", true).await.assert_no_content();
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(
        (&messages[3]["model_name"], &messages[3]["status"]),
        (&json!("gemma"), &json!("done"))
    );

    trial(TRIAL).await;
    go_on(&app, &user, &uid, "Is it paid?", true).await.assert_no_content();
    assert_eq!(settled(&app, &user, &uid).await[5]["model_name"], "Test model");
}

#[laravel::test]
async fn a_free_answer_spends_nothing_around_it(app: Application) -> laravel::Result<()> {
    let (user, _) = guest_of_gemma().await;
    for (slug, purpose) in [("veo", "video"), ("brush", "image"), ("meaner", "embedding")] {
        add_model(slug, purpose).await;
    }

    for text in ["make a video", "every morning", "Just talk"] {
        let uid = begin(&app, &user, text).await;
        assert_eq!(settled(&app, &user, &uid).await[1]["status"], "done");
    }
    meanings::understand().await?;
    app.get("/search/meaning?q=talk").acting_as(&user).await.assert_ok();

    assert_eq!(
        count!("SELECT count(*) FROM usage_calls WHERE funding <> 'free' OR cost_nano > 0 OR hold_nano > 0"),
        0
    );
    assert_eq!(
        count!("SELECT (SELECT count(*) FROM videos) + (SELECT count(*) FROM loops) + (SELECT count(*) FROM meanings)"),
        0
    );

    trial(TRIAL).await;
    meanings::understand().await?;
    assert!(count!("SELECT count(*) FROM meanings") > 0);
    Ok(())
}

#[laravel::test]
async fn a_free_answer_never_thinks_long(app: Application) -> laravel::Result<()> {
    let (user, _) = guest_of_gemma().await;
    db::query!("UPDATE ai_models SET thinks = 1").update().await?;

    let chat: Value = app
        .post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-hard", "content": "A hard one", "free": true, "depth": "think" }))
        .await
        .assert_ok()
        .json();
    let messages = settled(&app, &user, chat["uid"].as_str().unwrap()).await;
    assert_eq!(messages[1]["content"], "Hello world after 1 turns");
    Ok(())
}

#[laravel::test]
async fn crumbs_of_a_plan_pay_for_nothing(_app: Application) -> laravel::Result<()> {
    let (user, _) = guest_of_gemma().await;
    trial(2_000_000).await;
    let brush = add_model("brush", "image").await;

    let brush: AiModel = db::query!("SELECT * FROM available_models WHERE id = {brush}")
        .select_one_as()
        .await?
        .unwrap();
    let room = budgets::room(&user, &brush, charges::markup("image", &brush).await?).await?;

    assert_eq!((room.nano, room.status), (0, 402));
    Ok(())
}

#[laravel::test]
async fn a_free_model_needs_the_consent_of_everybody_in_the_chat(app: Application) -> laravel::Result<()> {
    let (user, _) = guest_of_gemma().await;
    let uid = begin(&app, &user, "Hello").await;
    settled(&app, &user, &uid).await;

    app.put("/settings/consent")
        .acting_as(&user)
        .json(json!({ "free": false }))
        .await
        .assert_no_content();
    go_on(&app, &user, &uid, "More", true).await.assert_status(402);

    free::agree(user.id, true).await?;
    let other = person("bob@example.com").await;
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {other.id}, 'writer', 1 FROM chats"
    )
    .insert()
    .await?;
    go_on(&app, &user, &uid, "More", true).await.assert_status(402);
    assert_eq!(settled(&app, &user, &uid).await.len(), 2);
    Ok(())
}

#[laravel::test]
async fn free_answers_of_a_day_are_counted(app: Application) -> laravel::Result<()> {
    let (user, _) = guest_of_gemma().await;
    db::query!("UPDATE platform SET free_answers = 1").update().await?;

    let uid = begin(&app, &user, "One").await;
    settled(&app, &user, &uid).await;
    go_on(&app, &user, &uid, "Two", true).await.assert_status(402);

    db::query!("UPDATE usage_calls SET created_at = created_at - 86400000")
        .update()
        .await?;
    go_on(&app, &user, &uid, "Two", true).await.assert_no_content();
    Ok(())
}

#[laravel::test]
async fn questions_in_line_go_on_for_free_when_the_person_says_so(app: Application) {
    let (user, _) = guest_of_gemma().await;
    trial(TRIAL).await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;

    trial(0).await;
    for text in ["And now?", "And then?"] {
        app.post(format!("/c/{uid}/queue"))
            .acting_as(&user)
            .json(json!({ "client_id": format!("client-{text}"), "content": text }))
            .await
            .assert_ok();
    }
    assert_eq!(settled(&app, &user, &uid).await.len(), 2);

    app.put(format!("/c/{uid}/queue"))
        .acting_as(&user)
        .json(json!({ "free": true }))
        .await
        .assert_ok();
    let mut messages = Vec::new();
    for _ in 0..200 {
        messages = settled(&app, &user, &uid).await;
        if messages.len() == 6 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert_eq!(
        (&messages[3]["model_name"], &messages[5]["model_name"]),
        (&json!("gemma"), &json!("gemma"))
    );
}

#[laravel::test]
async fn the_spare_free_model_stands_in_openly(app: Application) -> laravel::Result<()> {
    let (user, _) = guest_of_gemma().await;
    let uid = begin(&app, &user, "broken").await;
    let answer = settled(&app, &user, &uid).await.pop().unwrap();
    assert_eq!(answer["status"], "failed");

    let spare = free_model("spare-model").await;
    db::query!("UPDATE model_roles SET spare_id = {spare} WHERE role = 'free'")
        .update()
        .await?;
    app.post(format!("/c/{uid}/messages/{}/answers", answer["id"]))
        .acting_as(&user)
        .json(json!({ "free": true }))
        .await
        .assert_no_content();
    let answer = settled(&app, &user, &uid).await.pop().unwrap();
    assert_eq!(
        (&answer["model_name"], &answer["stands_in_for"]),
        (&json!("spare-model"), &json!("gemma"))
    );
    assert_eq!(count!("SELECT count(*) FROM usage_calls WHERE cost_nano > 0"), 0);
    Ok(())
}

#[laravel::test]
async fn a_free_model_is_not_chosen_like_the_others(app: Application) -> laravel::Result<()> {
    let (user, gemma) = guest_of_gemma().await;

    assert!(AiModel::for_chat(None).await?.iter().all(|model| model.id != gemma));
    app.post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-sly", "content": "Hi", "model_id": gemma }))
        .await
        .assert_status(409);

    db::query!("UPDATE ai_models SET output_pico = 1 WHERE id = {gemma}")
        .update()
        .await?;
    assert!(free::offer(user.id).await?.is_none());
    Ok(())
}

#[laravel::test]
async fn a_free_model_answers_alone_instead_of_a_comparison(app: Application) {
    let (user, _) = guest_of_gemma().await;
    let models = [
        count!("SELECT id FROM ai_models WHERE slug <> 'gemma'"),
        add_model("second-model", "chat").await,
    ];
    trial(TRIAL).await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;

    trial(0).await;
    let ask = async |text: &str, free: bool| {
        app.post(format!("/c/{uid}/messages"))
            .acting_as(&user)
            .json(json!({ "client_id": format!("client-{text}"), "content": text, "free": free, "compare": models }))
            .await
    };
    ask("And now?", false).await.assert_status(402);
    ask("And now?", true).await.assert_no_content();
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(
        (&messages[3]["model_name"], &messages[3]["comparison"]),
        (&json!("gemma"), &Value::Null)
    );

    trial(TRIAL).await;
    ask("And together?", true).await.assert_no_content();
    assert_ne!(settled(&app, &user, &uid).await[5]["comparison"], Value::Null);
}
