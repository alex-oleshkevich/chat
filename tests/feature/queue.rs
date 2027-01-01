use std::time::Duration;

use app::actions::queue;
use app::models::User;
use app::support::live::Live;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{add_model, connect_model, person, settled, start_chat};

async fn wait_in_line(app: &Application, user: &User, uid: &str, question: Value) -> Value {
    app.post(format!("/c/{uid}/queue"))
        .acting_as(user)
        .json(question)
        .await
        .assert_ok()
        .json()
}

async fn line(app: &Application, user: &User, uid: &str) -> Value {
    app.get(format!("/c/{uid}/queue"))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

async fn go_on(app: &Application, user: &User, uid: &str) -> Value {
    app.put(format!("/c/{uid}/queue"))
        .acting_as(user)
        .json(json!({}))
        .await
        .assert_ok()
        .json()
}

/// An answer stopped after its first word. A question without any answer would be asked again with the next one.
async fn stop(app: &Application, user: &User, uid: &str) {
    for _ in 0..200 {
        let begun = db::query!("SELECT EXISTS (SELECT 1 FROM messages WHERE role = 'assistant' AND content <> '')")
            .scalar::<bool>()
            .await
            .unwrap();
        if begun == Some(true) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    app.delete(format!("/c/{uid}/answer"))
        .acting_as(user)
        .await
        .assert_no_content();
    settled(app, user, uid).await;
}

/// Waits until the chat has this many messages and nothing is being written.
async fn grown(app: &Application, user: &User, uid: &str, count: usize) -> Vec<String> {
    for _ in 0..200 {
        let messages = settled(app, user, uid).await;
        if messages.len() == count {
            return messages
                .iter()
                .map(|message| message["content"].as_str().unwrap().to_owned())
                .collect();
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    panic!("the chat never got {count} messages");
}

async fn chat_id(uid: &str) -> i64 {
    db::query!("SELECT id FROM chats WHERE uid = {uid}")
        .scalar::<i64>()
        .await
        .unwrap()
        .unwrap()
}

#[laravel::test]
async fn waiting_questions_go_out_one_by_one_with_no_page_open(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "a slow start").await;
    for name in ["second", "third"] {
        let question = json!({ "client_id": format!("client-{name}"), "content": name });
        wait_in_line(&app, &user, &uid, question.clone()).await;
        wait_in_line(&app, &user, &uid, question).await;
    }
    let waiting = line(&app, &user, &uid).await;
    assert_eq!(waiting["questions"].as_array().unwrap().len(), 2);
    assert_eq!(waiting["paused"], false);

    stop(&app, &user, &uid).await;
    assert_eq!(line(&app, &user, &uid).await["paused"], true);
    queue::tick().await.unwrap();
    assert_eq!(
        settled(&app, &user, &uid).await.len(),
        2,
        "a stopped answer holds the line"
    );

    go_on(&app, &user, &uid).await;
    let words = grown(&app, &user, &uid, 6).await;
    assert_eq!((words[2].as_str(), words[4].as_str()), ("second", "third"));
    assert_eq!(line(&app, &user, &uid).await["questions"], json!([]));
}

#[laravel::test]
async fn a_failed_answer_holds_the_line_until_one_goes_well(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let spare = add_model("spare-model", "chat").await;
    let uid = start_chat(&app, &user, "a slow start").await;
    for content in ["broken one", "after it"] {
        let client_id = format!("client-{content}");
        wait_in_line(&app, &user, &uid, json!({ "client_id": client_id, "content": content })).await;
    }
    stop(&app, &user, &uid).await;
    go_on(&app, &user, &uid).await;

    grown(&app, &user, &uid, 4).await;
    let waiting = line(&app, &user, &uid).await;
    assert_eq!(
        (&waiting["paused"], &waiting["questions"][0]["content"]),
        (&json!(true), &json!("after it"))
    );

    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-aside", "content": "ahead of the line", "model_id": spare }))
        .await
        .assert_no_content();
    assert_eq!(grown(&app, &user, &uid, 8).await[6], "after it");
}

#[laravel::test]
async fn a_restart_loses_no_question_and_sends_none_twice(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;
    let (chat_id, user_id) = (chat_id(&uid).await, user.id);
    // The server went away after an answer and before the next question.
    for name in ["client-known", "client-second"] {
        let question = json!({ "client_id": name, "content": name, "files": [] }).to_string();
        db::query!(
            "INSERT INTO queued_questions (chat_id, user_id, client_id, question, created_at)
             VALUES ({chat_id}, {user_id}, {name}, {question}, 1)"
        )
        .insert()
        .await?;
    }
    db::query!("UPDATE messages SET client_id = 'client-known' WHERE chat_id = {chat_id} AND role = 'user'")
        .update()
        .await?;

    let (first, second) = tokio::join!(queue::tick(), queue::tick());
    first?;
    second?;

    let words = grown(&app, &user, &uid, 4).await;
    assert_eq!(words[2], "client-second");
    assert_eq!(line(&app, &user, &uid).await["questions"], json!([]));
    Ok(())
}

#[laravel::test]
async fn a_used_up_plan_holds_the_question_and_says_why(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;
    db::query!("UPDATE platform SET trial_nano = 1000").update().await?;

    let question = json!({ "client_id": "client-second", "content": "And now?", "web": true });
    let waiting = wait_in_line(&app, &user, &uid, question).await;
    assert_eq!((&waiting["paused"], &waiting["status"]), (&json!(true), &json!(402)));
    assert!(waiting["reason"].is_string());

    db::query!("UPDATE platform SET trial_nano = 300000000")
        .update()
        .await?;
    queue::tick().await?;
    assert_eq!(settled(&app, &user, &uid).await.len(), 2, "only the person lets it go");
    app.put(format!("/c/{uid}/queue"))
        .acting_as(&user)
        .json(json!({ "web": false }))
        .await
        .assert_ok();
    assert_eq!(grown(&app, &user, &uid, 4).await[2], "And now?");
    assert_eq!(db::query!("SELECT web FROM chats").scalar::<bool>().await?, Some(false));
    Ok(())
}

#[laravel::test]
async fn a_question_waits_with_everything_it_was_asked_with(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let file: Value = app
        .post("/files")
        .acting_as(&user)
        .attach("file", Attachment::from_data(b"Mugs cost 12".to_vec(), "prices.txt"))
        .await
        .assert_ok()
        .json();
    let skill: Value = app
        .post("/skills")
        .acting_as(&user)
        .json(json!({ "title": "Prices", "about": "", "instructions": "Look at the prices", "fields": [] }))
        .await
        .assert_ok()
        .json();
    let uid = start_chat(&app, &user, "a slow start").await;

    let question = json!({
        "client_id": "client-second", "content": "Compare", "files": [file["uid"]], "skill": skill["uid"], "web": false,
    });
    let waiting = wait_in_line(&app, &user, &uid, question).await["questions"][0].clone();
    assert_eq!(waiting["files"][0]["name"], "prices.txt");
    assert_eq!(waiting["skill"]["title"], "Prices");

    stop(&app, &user, &uid).await;
    go_on(&app, &user, &uid).await;
    grown(&app, &user, &uid, 4).await;
    let asked = settled(&app, &user, &uid).await[2].clone();
    assert_eq!(
        (&asked["files"][0]["name"], &asked["skill"]),
        (&json!("prices.txt"), &json!("Prices"))
    );
}

#[laravel::test]
async fn questions_from_an_old_page_wait_for_the_person(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;

    let waiting: Value = app
        .post(format!("/c/{uid}/queue?paused=true"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-old", "content": "Left long ago" }))
        .await
        .assert_ok()
        .json();
    assert_eq!((&waiting["paused"], &waiting["reason"]), (&json!(true), &Value::Null));
    queue::tick().await.unwrap();
    assert_eq!(settled(&app, &user, &uid).await.len(), 2);

    app.delete(format!("/c/{uid}/queue/client-old"))
        .acting_as(&user)
        .await
        .assert_no_content();
    app.delete(format!("/c/{uid}/queue/client-old"))
        .acting_as(&user)
        .await
        .assert_not_found();
}

#[laravel::test]
async fn everyone_in_a_shared_chat_has_their_own_line(app: Application) -> laravel::Result<()> {
    let (ann, bob, eve) = (
        person("ann@example.com").await,
        person("bob@example.com").await,
        person("eve@example.com").await,
    );
    connect_model().await;
    let uid = start_chat(&app, &ann, "a slow start").await;
    let (chat_id, bob_id) = (chat_id(&uid).await, bob.id);
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({chat_id}, {bob_id}, 'writer', 1)"
    )
    .insert()
    .await?;
    wait_in_line(
        &app,
        &ann,
        &uid,
        json!({ "client_id": "client-of-ann", "content": "Secret of Ann" }),
    )
    .await;
    let seen = wait_in_line(
        &app,
        &bob,
        &uid,
        json!({ "client_id": "client-of-bob", "content": "Bob asks" }),
    )
    .await;

    assert_eq!(
        (seen["questions"].as_array().unwrap().len(), &seen["others"]),
        (1, &json!(1))
    );
    assert!(!seen.to_string().contains("Secret of Ann"));
    app.delete(format!("/c/{uid}/queue/client-of-ann"))
        .acting_as(&bob)
        .await
        .assert_not_found();
    app.get(format!("/c/{uid}/queue"))
        .acting_as(&eve)
        .await
        .assert_not_found();
    let events = db::query!("SELECT string_agg(payload, ',') FROM chat_events")
        .scalar::<String>()
        .await?;
    assert!(!events.unwrap().contains("Secret of Ann"));

    app.delete(format!("/c/{uid}/people/{bob_id}"))
        .acting_as(&ann)
        .await
        .assert_ok();
    let left = line(&app, &ann, &uid).await;
    assert_eq!(
        (left["questions"].as_array().unwrap().len(), &left["others"]),
        (1, &json!(0))
    );
    Ok(())
}

/// Lets a question go that has waited for a minute already.
async fn answer_a_long_wait(app: &Application, user: &User, uid: &str, name: &str) {
    app.post(format!("/c/{uid}/queue?paused=true"))
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{name}"), "content": name }))
        .await
        .assert_ok();
    db::query!("UPDATE queued_questions SET created_at = created_at - 60000")
        .update()
        .await
        .unwrap();
    let before = settled(app, user, uid).await.len();
    go_on(app, user, uid).await;
    grown(app, user, uid, before + 2).await;
}

async fn told() -> Vec<(String, String)> {
    // The notice comes a moment after the answer.
    tokio::time::sleep(Duration::from_millis(300)).await;

    db::query!("SELECT kind, link FROM notices WHERE read_at IS NULL ORDER BY id")
        .select_as()
        .await
        .unwrap()
}

#[laravel::test]
async fn a_person_who_left_is_told_that_a_long_answer_is_ready(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;
    let chat_id = chat_id(&uid).await;
    assert_eq!(told().await, [], "a quick answer is not worth a notice");

    let live = laravel::resolve::<Live>().await?;
    let page = live.enter(chat_id, user.id, "Ann", Some("tab-1".to_owned()));
    answer_a_long_wait(&app, &user, &uid, "while looking").await;
    assert_eq!(told().await, [], "the chat is on the screen");

    app.put(format!("/c/{uid}/attention"))
        .acting_as(&user)
        .json(json!({ "tab": "tab-1", "away": true }))
        .await
        .assert_no_content();
    answer_a_long_wait(&app, &user, &uid, "while away").await;
    let answer = settled(&app, &user, &uid).await.last().unwrap()["id"].clone();
    let link = format!("/c/{uid}?at={answer}");
    assert_eq!(told().await, [("answer".to_owned(), link)]);
    drop(page);

    app.put(format!("/notices?about=/c/{uid}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    assert_eq!(told().await, []);
    Ok(())
}
