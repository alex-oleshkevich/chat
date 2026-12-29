use std::time::Duration;

use crate::support::{add_model, bill, connect_model, person, settled, start_chat};
use app::actions::{answers, queue};
use app::models::User;
use laravel::db;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

async fn compare(app: &Application, user: &User, text: &str, models: &[i64]) -> String {
    app.post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{text}"), "content": text, "compare": models }))
        .await
        .assert_ok()
        .json()["uid"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// Waits until all the models are done, then returns the open branch and the answers beside it.
async fn answered(app: &Application, user: &User, uid: &str) -> (Vec<Value>, Vec<Value>) {
    for _ in 0..500 {
        let page: Value = app
            .get(format!("/c/{uid}/messages"))
            .acting_as(user)
            .json(json!({}))
            .await
            .json();
        let list = |name: &str| page[name].as_array().unwrap().clone();
        let (messages, beside) = (list("messages"), list("beside"));
        if messages
            .iter()
            .chain(&beside)
            .all(|message| message["status"] != "streaming")
        {
            return (messages, beside);
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    panic!("the answers never finished");
}

async fn pick(app: &Application, user: &User, uid: &str, answer: &Value) -> TestResponse {
    let id = &answer["comparison"]["id"];

    app.put(format!("/c/{uid}/comparisons/{id}"))
        .acting_as(user)
        .json(json!({ "answer_id": answer["id"] }))
        .await
}

async fn differences(app: &Application, user: &User, uid: &str, answer: &Value) -> TestResponse {
    let id = &answer["comparison"]["id"];

    app.post(format!("/c/{uid}/comparisons/{id}/differences"))
        .acting_as(user)
        .json(json!({}))
        .await
}

#[laravel::test]
async fn the_chat_goes_on_with_the_answer_a_person_chose(app: Application) {
    let user = person("ann@example.com").await;
    let models = [
        connect_model().await,
        add_model("second-model", "chat").await,
        add_model("third-model", "chat").await,
    ];
    let uid = compare(&app, &user, "What is new?", &models).await;

    let (messages, beside) = answered(&app, &user, &uid).await;
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[1]["model_name"], "Test model");
    assert_eq!(messages[1]["comparison"]["decided"], false);
    assert_eq!(messages[1]["versions"], json!([messages[1]["id"]]));
    let names: Vec<&Value> = beside.iter().map(|answer| &answer["model_name"]).collect();
    assert_eq!(names, ["second-model", "third-model"]);
    for answer in beside.iter().chain([&messages[1]]) {
        assert_eq!(answer["content"], "Hello world after 1 turns");
        assert_eq!(bill(answer).await.1, "computed");
    }

    pick(&app, &user, &uid, &beside[0]).await.assert_no_content();
    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-second", "content": "And then?" }))
        .await
        .assert_no_content();

    let (messages, beside) = answered(&app, &user, &uid).await;
    assert_eq!(messages.len(), 4);
    assert_eq!(messages[1]["model_name"], "second-model");
    assert_eq!(messages[1]["comparison"]["decided"], true);
    assert_eq!(messages[3]["model_name"], "second-model");
    assert_eq!(messages[3]["content"], "Hello world after 3 turns");
    assert_eq!(beside.len(), 2);

    // Going back to another answer leaves what was said after the first choice within reach.
    pick(&app, &user, &uid, &beside[0]).await.assert_no_content();
    assert_eq!(answered(&app, &user, &uid).await.0.len(), 2);
    pick(&app, &user, &uid, &messages[1]).await.assert_no_content();
    assert_eq!(answered(&app, &user, &uid).await.0.len(), 4);
}

#[laravel::test]
async fn one_answer_stops_and_the_others_stay(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("slow-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;

    let slow = db::query!("SELECT id FROM messages WHERE model_name = 'slow-model'")
        .scalar::<i64>()
        .await
        .unwrap()
        .unwrap();
    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-second", "content": "Too early" }))
        .await
        .assert_status(409);
    for _ in 0..500 {
        let done = db::query!("SELECT count(*) FROM messages WHERE status = 'done' AND role = 'assistant'")
            .scalar::<i64>()
            .await
            .unwrap();
        if done == Some(1) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    app.delete(format!("/c/{uid}/answer?id={slow}"))
        .acting_as(&user)
        .await
        .assert_no_content();

    let (messages, beside) = answered(&app, &user, &uid).await;
    assert_eq!(messages[1]["status"], "done");
    assert_eq!(beside[0]["status"], "stopped");
}

#[laravel::test]
async fn a_silent_model_is_not_waited_for(app: Application) {
    let user = person("ann@example.com").await;
    let good = connect_model().await;
    let silent = add_model("silent-model", "chat").await;
    let uid = compare(&app, &user, "What is new?", &[silent, good]).await;

    let (messages, beside) = answered(&app, &user, &uid).await;

    assert_eq!(beside[0]["error_code"], "provider_down");
    assert_eq!(bill(&beside[0]).await.0, 0);
    assert_eq!(messages[1]["model_name"], "Test model");
    assert_eq!(messages[1]["comparison"]["decided"], false);
}

#[laravel::test]
async fn one_model_or_the_same_twice_is_no_comparison(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let (first, second) = (connect_model().await, add_model("second-model", "chat").await);

    for models in [vec![first], vec![first, first], vec![first, second, first, second]] {
        app.post("/chats")
            .acting_as(&user)
            .json(json!({ "client_id": "client-one", "content": "Hi", "compare": models }))
            .await
            .assert_status(422);
    }

    assert_eq!(
        db::query!("SELECT count(*) FROM messages").scalar::<i64>().await?,
        Some(0)
    );
    Ok(())
}

#[laravel::test]
async fn money_for_one_answer_is_not_enough_for_three(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let models = [
        connect_model().await,
        add_model("second-model", "chat").await,
        add_model("third-model", "chat").await,
    ];
    db::query!("UPDATE platform SET trial_nano = 40000000").update().await?;

    app.post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-many", "content": "Hi", "compare": models }))
        .await
        .assert_status(409);
    assert_eq!(
        db::query!("SELECT count(*) FROM messages").scalar::<i64>().await?,
        Some(0)
    );

    start_chat(&app, &user, "Hi").await;
    Ok(())
}

#[laravel::test]
async fn compared_answers_change_nothing(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "make a page about cups", &models).await;

    answered(&app, &user, &uid).await;

    assert_eq!(
        db::query!("SELECT count(*) FROM artifacts").scalar::<i64>().await?,
        Some(0)
    );
    Ok(())
}

#[laravel::test]
async fn differences_are_looked_for_once(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, beside) = answered(&app, &user, &uid).await;

    for _ in 0..2 {
        let found: Value = differences(&app, &user, &uid, &messages[1]).await.assert_ok().json();

        assert_eq!(found["answers"], json!([messages[1]["id"], beside[0]["id"]]));
        assert_eq!(
            found["rows"],
            json!([{
                "about": "Greeting",
                "said": [{ "words": "To the world", "quote": "hello  **world**" }, { "words": "To nobody", "quote": "" }],
                "odd": 0,
            }])
        );
    }

    assert_eq!(
        db::query!("SELECT count(*) FROM usage_calls WHERE origin = 'comparison' AND status = 'settled'")
            .scalar::<i64>()
            .await?,
        Some(1)
    );
    Ok(())
}

#[laravel::test]
async fn one_ready_answer_has_nothing_to_differ_from(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("broken-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, beside) = answered(&app, &user, &uid).await;

    assert_eq!(beside[0]["error_code"], "key_rejected");
    differences(&app, &user, &uid, &messages[1]).await.assert_status(409);
}

#[laravel::test]
async fn another_try_of_one_model_stays_in_its_place(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, beside) = answered(&app, &user, &uid).await;

    for old in [&beside[0], &messages[1]] {
        let id = &old["id"];
        app.post(format!("/c/{uid}/messages/{id}/answers"))
            .acting_as(&user)
            .json(json!({ "model_id": null }))
            .await
            .assert_no_content();

        let (now, others) = answered(&app, &user, &uid).await;
        assert_eq!(now[1]["model_name"], "Test model");
        assert_eq!(others.len(), 1);
        let place = |answer: &Value| answer["comparison"]["place"].clone();
        let again = now.iter().chain(&others).find(|answer| place(answer) == place(old));
        assert!(again.unwrap()["id"].as_i64() > id.as_i64());
    }

    // Another model answers outside of the comparison, as a version of the chosen one.
    let (messages, _) = answered(&app, &user, &uid).await;
    app.post(format!("/c/{uid}/messages/{}/answers", messages[1]["id"]))
        .acting_as(&user)
        .json(json!({ "model_id": models[1] }))
        .await
        .assert_no_content();
    let version = settled(&app, &user, &uid).await[1].clone();
    assert_eq!(version["comparison"], Value::Null);
    assert_eq!(version["versions"], json!([messages[1]["id"], version["id"]]));
}

#[laravel::test]
async fn a_found_answer_opens_beside_the_chosen_one(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, beside) = answered(&app, &user, &uid).await;

    app.get(format!("/c/{uid}?at={}", beside[0]["id"]))
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("page.messages.1.id", &messages[1]["id"])
        .equals("page.beside.0.id", &beside[0]["id"])
        .equals("at", &beside[0]["id"])
        .equals("chat.compare", json!(models));
}

#[laravel::test]
async fn the_choice_belongs_to_those_who_write(app: Application) {
    let (owner, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &owner, "What is new?", &models).await;
    let (_, beside) = answered(&app, &owner, &uid).await;

    pick(&app, &stranger, &uid, &beside[0]).await.assert_not_found();

    let (chat, reader) = (&uid, stranger.id);
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {reader}, 'reader', 1 FROM chats WHERE uid = {chat}"
    )
    .insert()
    .await
    .unwrap();
    pick(&app, &stranger, &uid, &beside[0]).await.assert_forbidden();
    differences(&app, &stranger, &uid, &beside[0]).await.assert_forbidden();
}

#[laravel::test]
async fn a_chat_remembers_what_it_compares(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;

    for (wanted, kept) in [(json!(models), json!(models)), (json!([]), json!([]))] {
        app.patch(format!("/c/{uid}"))
            .acting_as(&user)
            .json(json!({ "compare": wanted }))
            .await
            .assert_no_content();
        app.get(format!("/c/{uid}"))
            .acting_as(&user)
            .await
            .assert_inertia()
            .equals("chat.compare", kept);
    }
}

#[laravel::test]
async fn another_try_of_an_older_column_leaves_the_chat_where_it_is(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("broken-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (_, beside) = answered(&app, &user, &uid).await;
    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-second", "content": "And then?" }))
        .await
        .assert_no_content();
    let (before, _) = answered(&app, &user, &uid).await;

    app.post(format!("/c/{uid}/messages/{}/answers", beside[0]["id"]))
        .acting_as(&user)
        .json(json!({ "model_id": null }))
        .await
        .assert_no_content();

    let (now, others) = answered(&app, &user, &uid).await;
    let ids = |messages: &[Value]| messages.iter().map(|message| message["id"].clone()).collect::<Vec<_>>();
    assert_eq!(ids(&now), ids(&before));
    assert_eq!(others[0]["model_name"], "broken-model");
    assert!(others[0]["id"].as_i64() > beside[0]["id"].as_i64());
}

#[laravel::test]
async fn after_a_restart_the_chat_goes_on_with_a_whole_answer(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, beside) = answered(&app, &user, &uid).await;
    let cut = messages[1]["id"].as_i64().unwrap();
    db::query!("UPDATE messages SET status = 'streaming', created_at = 1 WHERE id = {cut}")
        .update()
        .await?;

    answers::recover(app.resolve().await).await?;

    let (now, others) = answered(&app, &user, &uid).await;
    assert_eq!(now[1]["id"], beside[0]["id"]);
    assert_eq!(others[0]["status"], "interrupted");
    app.get(format!("/c/{uid}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("chat.model_id", models[1]);
    Ok(())
}

#[laravel::test]
async fn words_between_people_stay_when_the_first_model_fails(app: Application) -> laravel::Result<()> {
    let (user, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, _) = answered(&app, &user, &uid).await;
    let (chat, guest) = (&uid, guest.id);
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {guest}, 'writer', 1 FROM chats WHERE uid = {chat}"
    )
    .insert()
    .await?;
    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-people", "content": "Look at this", "calls_ai": false }))
        .await
        .assert_no_content();
    let cut = messages[1]["id"].as_i64().unwrap();
    db::query!("UPDATE messages SET status = 'streaming', created_at = 1 WHERE id = {cut}")
        .update()
        .await?;

    answers::recover(app.resolve().await).await?;

    let (now, _) = answered(&app, &user, &uid).await;
    assert_eq!(now.len(), 3);
    assert_eq!(now[2]["content"], "Look at this");
    Ok(())
}

#[laravel::test]
async fn an_answer_replaced_by_another_try_does_not_come_back(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (messages, beside) = answered(&app, &user, &uid).await;
    app.post(format!("/c/{uid}/messages/{}/answers", messages[1]["id"]))
        .acting_as(&user)
        .json(json!({ "model_id": null }))
        .await
        .assert_no_content();
    let again = answered(&app, &user, &uid).await.0[1]["id"].as_i64().unwrap();
    db::query!("UPDATE messages SET status = 'streaming', created_at = 1 WHERE id = {again}")
        .update()
        .await?;

    answers::recover(app.resolve().await).await?;

    assert_eq!(answered(&app, &user, &uid).await.0[1]["id"], beside[0]["id"]);
    Ok(())
}

#[laravel::test]
async fn waiting_questions_wait_for_the_choice_too(app: Application) {
    let user = person("ann@example.com").await;
    let models = [connect_model().await, add_model("second-model", "chat").await];
    let uid = compare(&app, &user, "What is new?", &models).await;
    let (_, beside) = answered(&app, &user, &uid).await;

    let line: Value = app
        .post(format!("/c/{uid}/queue"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-second", "content": "And then?", "compare": models }))
        .await
        .assert_ok()
        .json();
    assert_eq!(line["paused"], true);
    queue::tick().await.unwrap();
    assert_eq!(answered(&app, &user, &uid).await.0.len(), 2);

    pick(&app, &user, &uid, &beside[0]).await.assert_no_content();

    let (messages, others) = answered(&app, &user, &uid).await;
    assert_eq!(messages.len(), 4);
    assert_eq!(messages[1]["id"], beside[0]["id"]);
    assert_eq!(messages[3]["comparison"]["decided"], false);
    assert_eq!(others.len(), 2);
}
