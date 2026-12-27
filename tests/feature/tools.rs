use crate::support::{bill, connect_model, person, settled, start_chat};
use app::actions::{connectors, web};
use app::models::{Seat, User};
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;

#[laravel::test]
async fn odd_addresses_are_refused(app: Application) {
    let _ = &app;
    for address in [
        "file:///etc/passwd",
        "http://localhost/",
        "http://127.1/",
        "http://a:b@example.com/",
        "http://[::1]:80/",
    ] {
        assert!(web::fetch(address, 10).await.is_err(), "{address}");
    }
}

#[laravel::test]
async fn the_model_makes_an_artifact_and_then_answers(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;

    let uid = start_chat(&app, &user, "make a page").await;
    let messages = settled(&app, &user, &uid).await;
    let answer = &messages[1];

    assert_eq!(answer["status"], "done", "{answer}");
    assert_eq!(answer["content"], "Hello world after 3 turns");
    assert_eq!(answer["steps"][0]["tool"], "create_artifact");
    assert_eq!(answer["steps"][0]["status"], "done");
    assert_eq!(answer["steps"][0]["title"], "Cups");
    assert_eq!(bill(answer).await.0, 2 * (60 * 1000 + 40 * 100 + 10 * 5000));
    let artifact = answer["artifacts"][0]["uid"].as_str().unwrap().to_owned();

    let raw = app.get(format!("/artifacts/{artifact}/raw")).acting_as(&user).await;
    raw.assert_ok();
    assert!(raw.header("content-security-policy").unwrap().starts_with("sandbox "));
    assert!(raw.text().contains("<h1>Cups</h1>"));

    let stranger = person("bob@example.com").await;
    app.get(format!("/artifacts/{artifact}/raw"))
        .acting_as(&stranger)
        .await
        .assert_not_found();
    let link = share(&app, &user, &artifact, "link").await;
    app.get(format!("/s/{link}")).await.assert_ok();
    share(&app, &user, &artifact, "private").await;
    app.get(format!("/s/{link}")).await.assert_not_found();
}

#[laravel::test]
async fn a_look_into_a_picture_is_not_a_failure(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let (user_id, workspace_id) = (user.id, Seat::of(&user).await.unwrap().workspace_id);
    db::query!(
        "INSERT INTO files (uid, workspace_id, user_id, name, mime, kind, origin, bytes, prompt, created_at)
         VALUES ('portrait', {workspace_id}, {user_id}, 'Portrait.png', 'image/png', 'image', 'generated', 1, 'A woman in a cafe', 0)"
    )
    .insert()
    .await
    .unwrap();

    let uid = start_chat(&app, &user, "look into portrait").await;
    let step = settled(&app, &user, &uid).await[1]["steps"][0].clone();

    assert_eq!(step["tool"], "read_file");
    assert_eq!(step["status"], "done", "{step}");
    assert!(step["detail"]["output"].as_str().unwrap().contains("A woman in a cafe"));
}

#[laravel::test]
async fn a_card_is_shown_saved_and_remembered(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;

    let uid = start_chat(&app, &user, "show a card").await;
    let messages = settled(&app, &user, &uid).await;
    let answer = &messages[1];
    let step = &answer["steps"][0];

    assert_eq!(answer["status"], "done", "{answer}");
    assert_eq!((&step["tool"], &step["status"]), (&json!("show_card"), &json!("done")));
    assert_eq!(step["detail"]["card"]["card"], "recipe");
    assert_eq!(step["detail"]["card"]["ingredients"][0]["name"], "Beet");

    let file = app
        .get(format!("/c/{uid}/messages/{}/download?format=md", answer["id"]))
        .acting_as(&user)
        .await;
    assert!(
        file.text().contains("**Borscht**") && file.text().contains("- Portions: 4"),
        "{}",
        file.text()
    );

    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "question-two", "content": "and with garlic?", "web": false }))
        .await
        .assert_no_content();
    let messages = settled(&app, &user, &uid).await;
    assert!(
        messages[3]["content"].as_str().unwrap().contains("knows the soup"),
        "{}",
        messages[3]
    );

    app.get("/cards").acting_as(&user).await.assert_not_found();
    app.get("/cards/video/..%2fsecrets").await.assert_not_found();
}

async fn share(app: &Application, user: &User, artifact: &str, access: &str) -> String {
    let changed: Value = app
        .patch(format!("/artifacts/{artifact}"))
        .acting_as(user)
        .json(json!({ "access": access }))
        .await
        .assert_ok()
        .json();

    changed["artifact"]["token"].as_str().unwrap_or_default().to_owned()
}

#[laravel::test]
async fn a_service_cannot_send_sign_in_requests_inside(_app: Application) {
    let named = |token: &str| {
        serde_json::from_value(json!({
            "authorization_endpoint": "https://1.1.1.1/authorize",
            "token_endpoint": token,
        }))
        .unwrap()
    };

    assert!(connectors::check_doors(&named("https://1.1.1.1/token")).await.is_ok());
    for inside in [
        "http://169.254.169.254/token",
        "https://10.0.0.1/token",
        "https://[fd00::1]/token",
        "file:///etc/passwd",
    ] {
        assert!(connectors::check_doors(&named(inside)).await.is_err(), "{inside}");
    }
}
