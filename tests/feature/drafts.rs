use app::models::User;
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{connect_model, person, settled, start_chat};

async fn write(app: &Application, user: &User, place: &str, content: &str, version: &Value) -> Value {
    app.put(format!("/drafts/{place}"))
        .acting_as(user)
        .json(json!({ "content": content, "version": version }))
        .await
        .assert_ok()
        .json()
}

async fn read(app: &Application, user: &User, place: &str) -> Value {
    app.get(format!("/drafts/{place}"))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

#[laravel::test]
async fn words_begun_on_one_device_are_on_the_other_and_never_overwritten(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;

    let phone = write(&app, &user, &uid, "Begun on the phone", &json!(0)).await;
    assert_eq!(read(&app, &user, &uid).await, phone);

    let computer = write(&app, &user, &uid, "Begun on the phone, ended here", &phone["version"]).await;
    assert!(computer["version"].as_i64() > phone["version"].as_i64());

    // The phone was offline and knows nothing of it.
    let refused = write(&app, &user, &uid, "Other words", &phone["version"]).await;
    assert_eq!(refused, computer);

    let spaced = write(&app, &user, &uid, "Ended here, and ", &computer["version"]).await;
    assert_eq!(spaced["content"], "Ended here, and");

    let empty = write(&app, &user, &uid, "", &spaced["version"]).await;
    assert_eq!(empty, json!({ "content": "", "version": 0 }));
    let late = write(&app, &user, &uid, "Typed before it was sent", &computer["version"]).await;
    assert_eq!(late["content"], "Typed before it was sent");
}

#[laravel::test]
async fn a_draft_is_seen_by_its_author_alone(app: Application) -> laravel::Result<()> {
    let (ann, bob, eve) = (
        person("ann@example.com").await,
        person("bob@example.com").await,
        person("eve@example.com").await,
    );
    connect_model().await;
    let uid = start_chat(&app, &ann, "What is new?").await;
    let bob_id = bob.id;
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {bob_id}, 'writer', 1 FROM chats"
    )
    .insert()
    .await?;
    write(&app, &ann, &uid, "Not said yet", &json!(0)).await;
    write(&app, &ann, "new:0", "A new thought", &json!(0)).await;

    assert_eq!(read(&app, &bob, &uid).await["content"], "");
    assert_eq!(read(&app, &bob, "new:0").await["content"], "");
    app.get(format!("/drafts/{uid}"))
        .acting_as(&eve)
        .await
        .assert_not_found();
    app.put(format!("/drafts/{uid}"))
        .acting_as(&eve)
        .json(json!({ "content": "Mine", "version": 0 }))
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn a_draft_outlives_the_trash_and_the_folder(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;
    settled(&app, &user, &uid).await;
    write(&app, &user, &uid, "Half a question", &json!(0)).await;
    app.delete(format!("/c/{uid}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    assert_eq!(read(&app, &user, &uid).await["content"], "Half a question");

    app.post("/folders").acting_as(&user).form([("name", "Kilns")]).await;
    let folder = db::query!("SELECT id FROM folders").scalar::<i64>().await?.unwrap();
    write(&app, &user, "new:0", "Outside", &json!(0)).await;
    write(&app, &user, &format!("new:{folder}"), "Inside", &json!(0)).await;
    app.delete(format!("/folders/{folder}")).acting_as(&user).await;
    assert_eq!(read(&app, &user, "new:0").await["content"], "Outside\n\nInside");

    db::query!("DELETE FROM messages").delete().await?;
    db::query!("DELETE FROM chats").delete().await?;
    assert_eq!(
        db::query!("SELECT count(*) FROM drafts WHERE chat_id IS NOT NULL")
            .scalar::<i64>()
            .await?,
        Some(0)
    );
    Ok(())
}

#[laravel::test]
async fn a_temporary_chat_leaves_no_draft(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let chat: Value = app
        .post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-one", "content": "A secret kiln", "temporary": true }))
        .await
        .assert_ok()
        .json();

    app.put(format!("/drafts/{}", chat["uid"].as_str().unwrap()))
        .acting_as(&user)
        .json(json!({ "content": "One more secret", "version": 0 }))
        .await
        .assert_not_found();
}

#[laravel::test]
async fn a_closed_page_learns_whether_its_question_has_arrived(app: Application) {
    let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &ann, "What is new?").await;
    settled(&app, &ann, &uid).await;
    app.post(format!("/c/{uid}/queue?paused=true"))
        .acting_as(&ann)
        .json(json!({ "client_id": "question-in-line", "content": "And then?" }))
        .await
        .assert_ok();
    app.post("/chats")
        .acting_as(&ann)
        .json(json!({ "client_id": "question-of-new-chat", "content": "Another talk" }))
        .await
        .assert_ok();

    for (user, place, question, taken) in [
        (&ann, uid.as_str(), "question-in-line", true),
        (&ann, uid.as_str(), "question-never-sent", false),
        (&ann, "new:0", "question-of-new-chat", true),
        (&bob, "new:0", "question-of-new-chat", false),
    ] {
        let answer: Value = app
            .get(format!("/drafts/{place}/questions/{question}"))
            .acting_as(user)
            .await
            .assert_ok()
            .json();
        assert_eq!(answer["taken"], taken, "{place} {question}");
    }
    app.get(format!("/drafts/{uid}/questions/question-in-line"))
        .acting_as(&bob)
        .await
        .assert_not_found();
}
