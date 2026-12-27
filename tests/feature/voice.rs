use crate::support::{add_model, bill, connect_model, person, settled, start_chat};
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

async fn spent(kind: &str) -> Option<i64> {
    db::query!("SELECT sum(cost_nano) FROM usage_calls WHERE kind = {kind} AND status = 'settled'")
        .scalar::<i64>()
        .await
        .unwrap()
}

#[laravel::test]
async fn a_recording_becomes_words(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let record = || Attachment::fake("voice.webm", 300);

    app.post("/voice")
        .acting_as(&user)
        .attach("audio", record())
        .await
        .assert_status(409);
    add_model("listener", "transcription").await;
    let heard: Value = app
        .post("/voice")
        .acting_as(&user)
        .attach("audio", record())
        .await
        .assert_ok()
        .json();

    assert_eq!(heard["text"], "Buy bread");
    assert_eq!(spent("transcription").await, Some(2_000_000));
}

#[laravel::test]
async fn an_answer_is_read_aloud_to_those_who_see_it(app: Application) {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    add_model("speaker", "speech").await;
    let uid = start_chat(&app, &user, "What is new?").await;
    let answer = settled(&app, &user, &uid).await[1]["id"].clone();
    let ask = |who, part: usize| {
        app.post(format!("/c/{uid}/messages/{answer}/voice"))
            .acting_as(who)
            .json(json!({ "part": part }))
    };

    let said: Value = ask(&user, 0).await.assert_ok().json();
    assert_eq!(said, json!({ "sound": "data:audio/mpeg;base64,c291bmQ=", "parts": 1 }));
    ask(&user, 1).await.assert_not_found();
    ask(&stranger, 0).await.assert_not_found();
}

#[laravel::test]
async fn a_text_becomes_a_recording_in_the_answer(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("speaker", "speech").await;

    let uid = start_chat(&app, &user, "record a greeting").await;
    let answer = &settled(&app, &user, &uid).await[1];

    assert_eq!(answer["status"], "done", "{answer}");
    assert_eq!(answer["files"][0]["kind"], "audio");
    assert_eq!(answer["files"][0]["name"], "Greeting.mp3");
}

#[laravel::test]
async fn another_model_answers_for_a_silent_one(app: Application) {
    let user = person("ann@example.com").await;
    let chosen = connect_model().await;
    let spare = add_model("spare-model", "chat").await;
    db::query!("INSERT INTO model_roles (role, model_id, spare_id) VALUES ('chat', {chosen}, {spare})")
        .insert()
        .await
        .unwrap();

    let uid = start_chat(&app, &user, "broken provider").await;
    let answer = settled(&app, &user, &uid).await[1].clone();

    assert_eq!(answer["status"], "done");
    assert_eq!(answer["model_name"], "spare-model");
    assert_eq!(answer["stands_in_for"], "Test model");
    assert!(bill(&answer).await.0 > 0);
}
