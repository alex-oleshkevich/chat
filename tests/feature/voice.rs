use crate::support::{add_model, bill, connect_model, person, settled, start_chat};
use app::actions::{stats, upkeep, voice};
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use laravel::{db, storage};
use serde_json::Value;

async fn spent(kind: &str) -> Option<i64> {
    db::query!("SELECT coalesce(sum(cost_nano), 0) FROM usage_calls WHERE kind = {kind} AND status = 'settled'")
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
async fn a_spare_model_hears_when_the_chosen_one_does_not(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let (deaf, spare) = (
        add_model("deaf-model", "transcription").await,
        add_model("listener", "transcription").await,
    );
    db::query!("UPDATE providers SET kind = 'openrouter'").update().await?;
    let speak = async || {
        app.post("/voice")
            .acting_as(&user)
            .attach("audio", Attachment::fake("voice.webm", 300))
            .await
    };
    db::query!("INSERT INTO model_roles (role, model_id) VALUES ('transcription', {deaf})")
        .insert()
        .await?;

    speak().await.assert_status(422);
    let troubles = stats::overview().await?.troubles;
    let trouble = troubles.iter().find(|trouble| trouble.name == "deaf-model").unwrap();
    assert!(trouble.problem.contains("No ears today"), "{}", trouble.problem);

    db::query!("UPDATE model_roles SET spare_id = {spare} WHERE role = 'transcription'")
        .update()
        .await?;
    let heard: Value = speak().await.assert_ok().json();
    assert_eq!(heard["text"], "Buy bread");
    let paid = db::query!("SELECT model_name FROM usage_calls WHERE status = 'settled'")
        .select_as::<String>()
        .await?;
    assert_eq!(paid, ["listener"]);
    Ok(())
}

#[laravel::test]
async fn an_error_that_looks_like_a_success_costs_nothing(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("muddled-model", "transcription").await;

    for kind in ["compatible", "openrouter"] {
        db::query!("UPDATE providers SET kind = {kind}").update().await?;
        app.post("/voice")
            .acting_as(&user)
            .attach("audio", Attachment::fake("voice.webm", 300))
            .await
            .assert_status(422);
    }

    assert_eq!(spent("transcription").await, Some(0));
    Ok(())
}

#[laravel::test]
async fn people_speak_only_when_a_model_is_open(_app: Application) -> laravel::Result<()> {
    connect_model().await;
    let listener = add_model("listener", "transcription").await;
    assert_eq!(voice::abilities().await?["hears"], true);

    db::query!("UPDATE ai_models SET featured = false WHERE id = {listener}")
        .update()
        .await?;
    assert_eq!(voice::abilities().await?["hears"], false);
    Ok(())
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
    let letters = said["letters"][0].clone();
    assert!(letters.as_i64().unwrap() > 0);
    assert_eq!(
        said,
        json!({ "sound": "data:audio/mpeg;base64,c291bmQ=", "parts": 1, "letters": [letters] })
    );
    ask(&user, 1).await.assert_not_found();
    ask(&stranger, 0).await.assert_not_found();

    assert_eq!(ask(&user, 0).await.assert_ok().json(), said);
    assert_eq!(calls("speech").await, 1, "hearing it again is free");
}

async fn calls(kind: &str) -> i64 {
    db::query!("SELECT count(*) FROM usage_calls WHERE kind = {kind}")
        .scalar::<i64>()
        .await
        .unwrap()
        .unwrap()
}

#[laravel::test]
async fn another_voice_reads_the_answer_anew(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("speaker", "speech").await;
    let uid = start_chat(&app, &user, "What is new?").await;
    let answer = settled(&app, &user, &uid).await[1]["id"].clone();
    db::query!("UPDATE providers SET kind = 'openai'")
        .update()
        .await
        .unwrap();
    let read = async || {
        app.post(format!("/c/{uid}/messages/{answer}/voice"))
            .acting_as(&user)
            .json(json!({ "part": 0 }))
            .await
            .assert_ok();
    };
    let choose = |voice: &str| {
        app.put("/settings/voice")
            .acting_as(&user)
            .json(json!({ "voice": voice }))
    };
    let voices = async || -> Value {
        app.get("/settings/voice")
            .acting_as(&user)
            .json(json!({}))
            .await
            .assert_ok()
            .json()
    };

    assert_eq!(voices().await["now"], "alloy");
    read().await;
    choose("nobody").await.assert_unprocessable();
    choose("nova").await.assert_no_content();
    assert_eq!(voices().await["now"], "nova");
    read().await;
    read().await;

    assert_eq!(calls("speech").await, 2);
}

#[laravel::test]
async fn sounds_of_deleted_answers_are_forgotten(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("speaker", "speech").await;
    let uid = start_chat(&app, &user, "What is new?").await;
    let answer = settled(&app, &user, &uid).await[1]["id"].clone();
    app.post(format!("/c/{uid}/messages/{answer}/voice"))
        .acting_as(&user)
        .json(json!({ "part": 0 }))
        .await
        .assert_ok();
    let kept = async || {
        db::query!("SELECT count(*) FROM speeches")
            .scalar::<i64>()
            .await
            .unwrap()
    };

    voice::forget_old().await.unwrap();
    assert_eq!(kept().await, Some(1));
    // A lost sound is made again in the same place.
    let uid_of = async || {
        db::query!("SELECT uid FROM speeches")
            .scalar::<String>()
            .await
            .unwrap()
            .unwrap()
    };
    let lost = uid_of().await;
    storage::delete(&format!("speech/{}/{lost}", &lost[lost.len() - 2..]))
        .await
        .unwrap();
    app.post(format!("/c/{uid}/messages/{answer}/voice"))
        .acting_as(&user)
        .json(json!({ "part": 0 }))
        .await
        .assert_ok();
    assert_eq!((uid_of().await, calls("speech").await), (lost, 2));
    db::query!("UPDATE chats SET deleted_at = 1").update().await.unwrap();
    upkeep::empty_trash().await.unwrap();
    voice::forget_old().await.unwrap();
    assert_eq!(kept().await, Some(0));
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
    db::query!("UPDATE ai_models SET input_pico = 1, output_pico = 1 WHERE id = {chosen}")
        .update()
        .await
        .unwrap();

    let uid = start_chat(&app, &user, "broken provider").await;
    let answer = settled(&app, &user, &uid).await[1].clone();

    assert_eq!(answer["status"], "done");
    assert_eq!(answer["model_name"], "spare-model");
    assert_eq!(answer["stands_in_for"], "Test model");
    assert!(bill(&answer).await.0 > 0);
}

#[laravel::test]
async fn an_answer_is_heard_while_it_is_written(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("speaker", "speech").await;
    let asked = json!({ "client_id": "client-aloud", "content": "slow story", "aloud": true });
    let uid = app.post("/chats").acting_as(&user).json(asked).await.assert_ok().json()["uid"]
        .as_str()
        .unwrap()
        .to_owned();
    let answer = loop {
        let page: Value = app
            .get(format!("/c/{uid}/messages"))
            .acting_as(&user)
            .json(json!({}))
            .await
            .json();
        if page["messages"][1]["content"] == "Hello out loud" {
            break page["messages"][1]["id"].clone();
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    };
    let voice = format!("/c/{uid}/messages/{answer}/voice");
    let ask = async || -> Value {
        app.post(&voice)
            .acting_as(&user)
            .json(json!({ "part": 0 }))
            .await
            .assert_ok()
            .json()
    };

    assert_eq!(ask().await["sound"], Value::Null);
    app.delete(format!("/c/{uid}/answer")).acting_as(&user).await;
    settled(&app, &user, &uid).await;
    assert_eq!(ask().await["parts"], 1);
}

#[laravel::test]
async fn a_description_becomes_a_song(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("composer", "music").await;

    let uid = start_chat(&app, &user, "compose a jingle").await;
    let answer = &settled(&app, &user, &uid).await[1];

    assert_eq!(answer["status"], "done", "{answer}");
    assert_eq!(answer["files"][0]["name"], "Jingle.mp3");
    assert_eq!(answer["files"][0]["bytes"], 7);
    assert_eq!(spent("music").await, Some(100_000_000));
}

#[laravel::test]
async fn sound_with_no_room_to_keep_it_is_not_paid_for(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("composer", "music").await;
    add_model("speaker", "speech").await;
    db::query!("UPDATE platform SET trial_files_bytes = 1000")
        .update()
        .await?;

    for wish in ["compose a jingle", "record a greeting"] {
        let uid = start_chat(&app, &user, wish).await;
        settled(&app, &user, &uid).await;
    }

    assert_eq!((spent("music").await, spent("speech").await), (Some(0), Some(0)));
    Ok(())
}
