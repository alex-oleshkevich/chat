use std::io::{Cursor, Read};

use crate::support::{PICTURE, add_model, bill, connect_model, person, settled, start_chat};
use app::actions::{chats, folders, meanings, upkeep, videos};
use app::models::{Seat, User};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::inertia::AssertablePage;
use laravel::testing::prelude::*;
use serde_json::Value;

#[laravel::test]
async fn a_fork_copies_the_chat_up_to_an_answer_and_goes_its_own_way(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    settled(&app, &user, &uid).await;
    let old = ask(&app, &user, &uid, "Second").await;

    let fork = start(&app, &user, &uid, &old[1], "forks").await;
    assert_eq!(start(&app, &user, &uid, &old[1], "forks").await, fork);
    let copied = settled(&app, &user, &fork).await;
    assert_eq!(copied.len(), 2);
    assert_eq!(copied[1]["content"], old[1]["content"]);
    assert_ne!(copied[1]["id"], old[1]["id"]);
    assert_eq!(copied[1]["parent_id"], copied[0]["id"]);
    assert_eq!(bill(&copied[1]).await.0, 0);

    let went_on = ask(&app, &user, &fork, "Another way").await;
    assert_eq!(went_on[3]["content"], "Hello world after 3 turns");
    assert_eq!(settled(&app, &user, &uid).await, old);

    show(&app, &user, &fork)
        .await
        .equals("chat.title", "Another way")
        .equals("origin.uid", &uid)
        .equals("origin.message_id", &old[1]["id"]);
    show(&app, &user, &uid)
        .await
        .equals("origin", Value::Null)
        .equals("forks.0.uid", &fork)
        .equals("forks.0.message_id", &old[1]["id"]);
}

#[laravel::test]
async fn work_in_a_fork_leaves_the_old_artifact_alone(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "make a page").await;
    let old = settled(&app, &user, &uid).await;

    let fork = start(&app, &user, &uid, &old[1], "forks").await;
    let copied = settled(&app, &user, &fork).await;
    let (before, after) = (&old[1]["artifacts"][0], &copied[1]["artifacts"][0]);
    assert_eq!(after["title"], "Cups");
    assert_ne!(after["uid"], before["uid"]);
    assert_eq!(copied[1]["steps"], old[1]["steps"]);

    let artifact = |link: &Value| format!("/artifacts/{}", link["uid"].as_str().unwrap());
    app.post(format!("{}/versions", artifact(after)))
        .acting_as(&user)
        .json(json!({ "content": "<h1>Mugs</h1>" }))
        .await
        .assert_successful();
    let kept: Value = app.get(artifact(before)).acting_as(&user).json(json!({})).await.json();
    assert_eq!(kept["artifact"]["content"], "<h1>Cups</h1>");
}

#[laravel::test]
async fn a_handoff_brings_a_brief_instead_of_messages(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;

    let fork = start(&app, &user, &uid, &old[1], "handoffs").await;
    assert_eq!(start(&app, &user, &uid, &old[1], "handoffs").await, fork);
    assert!(settled(&app, &user, &fork).await.is_empty());
    show(&app, &user, &fork)
        .await
        .equals("origin.brief", "They compare cups")
        .equals("origin.uid", &uid);
    let paid = db::query!("SELECT count(*) FROM usage_calls WHERE origin = 'handoff' AND status = 'settled'")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(paid, Some(1));

    let messages = ask(&app, &user, &fork, "Repeat the brief").await;
    assert_eq!(messages[1]["content"], "Hello knows the brief world after 1 turns");
}

#[laravel::test]
async fn a_fork_remembers_that_strangers_wrote_in_the_old_chat(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let calm = start(&app, &user, &uid, &old[1], "forks").await;
    let answer = old[1]["id"].as_i64().unwrap();
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at) VALUES ({answer}, 1, 'https://a.b', 'A', 'B', 1)"
    )
    .insert()
    .await
    .unwrap();
    let told = start(&app, &user, &uid, &old[1], "handoffs").await;
    let again = start(&app, &user, &told, &ask(&app, &user, &told, "Go on").await[1], "forks").await;

    assert!(!chats::has_strange_words(id_of(&calm).await).await.unwrap());
    assert!(chats::has_strange_words(id_of(&told).await).await.unwrap());
    assert!(chats::has_strange_words(id_of(&again).await).await.unwrap());
}

#[laravel::test]
async fn a_fork_outlives_the_old_chat(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let fork = start(&app, &user, &uid, &old[1], "forks").await;

    app.delete(format!("/c/{uid}"))
        .acting_as(&user)
        .await
        .assert_no_content();

    show(&app, &user, &fork)
        .await
        .equals("origin.uid", Value::Null)
        .equals("origin.title", Value::Null);
    assert_eq!(settled(&app, &user, &fork).await.len(), 2);
}

#[laravel::test]
async fn only_the_owner_forks_and_only_a_finished_answer(app: Application) {
    let (user, eve) = (person("ann@example.com").await, person("eve@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &user, "slow please").await;
    let page: Value = app
        .get(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({}))
        .await
        .json();
    let answer = page["messages"][1]["id"].as_i64().unwrap();

    let member = person("bob@example.com").await;
    let (chat_id, member_id) = (id_of(&uid).await, member.id);
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({chat_id}, {member_id}, 'writer', 1)"
    )
    .insert()
    .await
    .unwrap();

    for kind in ["forks", "handoffs"] {
        let path = format!("/c/{uid}/messages/{answer}/{kind}");
        let body = json!({ "client_id": "client-fork" });
        app.post(&path)
            .acting_as(&member)
            .json(body.clone())
            .await
            .assert_forbidden();
        app.post(&path)
            .acting_as(&eve)
            .json(body.clone())
            .await
            .assert_not_found();
        app.post(&path).acting_as(&user).json(body).await.assert_status(409);
    }
    app.delete(format!("/c/{uid}/answer")).acting_as(&user).await;
}

#[laravel::test]
async fn a_temporary_chat_leaves_no_forks_behind(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let created: Value = app
        .post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-secret", "content": "A secret", "temporary": true }))
        .await
        .assert_ok()
        .json();
    let uid = created["uid"].as_str().unwrap();
    let answer = settled(&app, &user, uid).await[1]["id"].clone();

    for kind in ["forks", "handoffs"] {
        app.post(format!("/c/{uid}/messages/{answer}/{kind}"))
            .acting_as(&user)
            .json(json!({ "client_id": "client-fork" }))
            .await
            .assert_unprocessable();
    }
}

#[laravel::test]
async fn a_brief_goes_on_into_a_fork_of_its_chat(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let told = start(&app, &user, &uid, &old[1], "handoffs").await;
    let answered = ask(&app, &user, &told, "Go on").await;

    let fork = start(&app, &user, &told, &answered[1], "forks").await;

    show(&app, &user, &fork)
        .await
        .equals("origin.brief", "They compare cups");
    let messages = ask(&app, &user, &fork, "And then").await;
    assert_eq!(messages.len(), 4);
    let known = db::query!("SELECT brief FROM chats WHERE uid = {fork}")
        .scalar::<String>()
        .await
        .unwrap();
    assert_eq!(known.as_deref(), Some("They compare cups"));
}

#[laravel::test]
async fn the_answer_that_was_pressed_is_the_topic_even_under_a_summary(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "Which kettle").await;
    let old = settled(&app, &user, &uid).await;
    let answer = old[1]["id"].as_i64().unwrap();
    db::query!("INSERT INTO summaries (message_id, text, created_at) VALUES ({answer}, 'They met', 1)")
        .insert()
        .await
        .unwrap();

    let fork = start(&app, &user, &uid, &old[1], "handoffs").await;

    show(&app, &user, &fork)
        .await
        .equals("origin.brief", "They compare kettles");
}

#[laravel::test]
async fn a_brief_is_paid_for_once_and_an_empty_one_makes_no_chat(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;

    let (one, other) = tokio::join!(
        start(&app, &user, &uid, &old[1], "handoffs"),
        start(&app, &user, &uid, &old[1], "handoffs")
    );
    assert_eq!(one, other);
    let paid = db::query!("SELECT count(*) FROM usage_calls WHERE origin = 'handoff'")
        .scalar::<i64>()
        .await?;
    assert_eq!(paid, Some(1));

    app.delete(format!("/c/{one}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    assert_ne!(start(&app, &user, &uid, &old[1], "handoffs").await, one);

    let empty = ask(&app, &user, &uid, "no brief").await;
    let before = db::query!("SELECT count(*) FROM chats").scalar::<i64>().await?;
    app.post(format!("/c/{uid}/messages/{}/handoffs", empty[3]["id"]))
        .acting_as(&user)
        .json(json!({ "client_id": "client-empty" }))
        .await
        .assert_status(502);
    assert_eq!(db::query!("SELECT count(*) FROM chats").scalar::<i64>().await?, before);

    // The provider refuses such words.
    let answer = old[1]["id"].as_i64().unwrap();
    db::query!("UPDATE messages SET content = 'broken' WHERE id = {answer}")
        .update()
        .await?;
    let refusal: Value = app
        .post(format!("/c/{uid}/messages/{answer}/handoffs"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-refused" }))
        .await
        .assert_status(502)
        .json();
    assert_eq!(refusal["message"], "The brief did not work out. Try again.");
    Ok(())
}

#[laravel::test]
async fn a_fork_takes_what_belongs_to_the_messages(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let (answer, chat_id, user_id) = (old[1]["id"].as_i64().unwrap(), id_of(&uid).await, user.id);
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at) VALUES ({answer}, 1, 'https://a.b', 'A', 'B', 1)"
    )
    .insert()
    .await?;
    db::query!("INSERT INTO summaries (message_id, text, created_at) VALUES ({answer}, 'They met', 1)")
        .insert()
        .await?;
    let file = db::query!(
        "INSERT INTO files (uid, workspace_id, user_id, chat_id, name, mime, kind, origin, bytes, created_at)
         SELECT 'file', workspace_id, {user_id}, {chat_id}, 'a.txt', 'text/plain', 'text', 'upload', 1, 1 FROM chats WHERE id = {chat_id}
         RETURNING id"
    )
    .insert_returning_id()
    .await?;
    db::query!("INSERT INTO message_files (message_id, file_id) VALUES ({answer}, {file})")
        .insert()
        .await?;
    db::query!("UPDATE messages SET depth = 'think' WHERE id = {answer}")
        .update()
        .await?;
    let question = old[0]["id"].as_i64().unwrap();
    let skill = db::query!(
        "INSERT INTO skills (uid, workspace_id, user_id, created_at, updated_at)
         SELECT 'skill', workspace_id, {user_id}, 1, 1 FROM chats WHERE id = {chat_id} RETURNING id"
    )
    .insert_returning_id()
    .await?;
    db::query!(
        "INSERT INTO skill_versions (skill_id, number, title, about, instructions, fields, author, created_at)
         VALUES ({skill}, 1, 'Cups', '', 'Compare', '[]', 'Ann', 1)"
    )
    .insert()
    .await?;
    db::query!("INSERT INTO message_skills (message_id, skill_id, number) VALUES ({question}, {skill}, 1)")
        .insert()
        .await?;

    let fork = start(&app, &user, &uid, &old[1], "forks").await;

    let old = &settled(&app, &user, &uid).await[1];
    let copied = &settled(&app, &user, &fork).await[1];
    for part in ["sources", "files", "summary", "depth", "model_name", "status"] {
        assert_eq!(copied[part], old[part], "{part}");
    }
    assert_eq!(copied["summary"], "They met");
    assert_eq!(copied["files"][0]["uid"], "file");
    let fork_id = id_of(&fork).await;
    let skills = db::query!(
        "SELECT count(*) FROM message_skills s JOIN messages m ON m.id = s.message_id WHERE m.chat_id = {fork_id} AND s.skill_id = {skill}"
    )
    .scalar::<i64>()
    .await?;
    assert_eq!(skills, Some(1));
    Ok(())
}

#[laravel::test]
async fn a_brief_leaves_with_the_chat(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let fork = start(&app, &user, &uid, &old[1], "handoffs").await;

    let file = app.get(format!("/c/{fork}/download?format=md")).acting_as(&user).await;
    file.assert_ok();
    assert!(String::from_utf8_lossy(file.bytes()).contains("They compare cups"));

    let archive = app.get("/export").acting_as(&user).await;
    let mut archive = zip::ZipArchive::new(Cursor::new(archive.bytes().to_vec())).unwrap();
    let briefs = (0..archive.len()).filter(|at| {
        let mut words = String::new();
        let _ = archive.by_index(*at).unwrap().read_to_string(&mut words);
        words.contains("They compare cups")
    });
    assert_eq!(briefs.count(), 2);
}

#[laravel::test]
async fn an_address_from_the_old_chats_may_be_opened_in_a_fork(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "Look at http://localhost/cups").await;
    let old = settled(&app, &user, &uid).await;
    let (question, answer, user_id) = (old[0]["id"].as_i64().unwrap(), old[1]["id"].as_i64().unwrap(), user.id);
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at) VALUES ({answer}, 1, 'https://a.b', 'A', 'B', 1)"
    )
    .insert()
    .await?;
    let file = db::query!(
        "INSERT INTO files (uid, workspace_id, user_id, name, mime, kind, origin, bytes, text, created_at)
         SELECT 'file', workspace_id, {user_id}, 'a.txt', 'text/plain', 'text', 'upload', 1, 'See http://localhost/plan', 1 FROM chats
         RETURNING id"
    )
    .insert_returning_id()
    .await?;
    db::query!("INSERT INTO message_files (message_id, file_id) VALUES ({question}, {file})")
        .insert()
        .await?;
    let told = start(&app, &user, &uid, &old[1], "handoffs").await;
    ask(&app, &user, &told, "Go on").await;

    for (page, refused) in [("cups", false), ("plan", false), ("secrets", true)] {
        // The address must not stand in the question as it is.
        let wish = format!(r#"please read_page {{"url":"http:\/\/localhost\/{page}"}}"#);
        let answer = ask(&app, &user, &told, &wish).await.pop().unwrap();
        let step = answer["steps"][0].to_string();
        assert!(step.contains("read_page"), "{step}");
        assert_eq!(
            step.contains("Only addresses from search results"),
            refused,
            "{page}: {step}"
        );
    }
    Ok(())
}

#[laravel::test]
async fn an_artifact_comes_as_it_stood_before_the_next_message(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "make a page").await;
    let old = settled(&app, &user, &uid).await;
    let page = old[1]["artifacts"][0]["uid"].as_str().unwrap().to_owned();
    let save = async |content: &str| {
        app.post(format!("/artifacts/{page}/versions"))
            .acting_as(&user)
            .json(json!({ "content": content }))
            .await
            .assert_ok();
    };
    save("<h1>Mugs</h1>").await;
    let next = ask(&app, &user, &uid, "Second").await;
    save("<h1>Bowls</h1>").await;
    let question = next[2]["id"].as_i64().unwrap();
    let pointed = json!({ "artifact": page, "title": "Cups", "number": 2, "name": "" }).to_string();
    db::query!("UPDATE messages SET pointed = {pointed} WHERE id = {question}")
        .update()
        .await?;

    let first = start(&app, &user, &uid, &next[1], "forks").await;
    assert_eq!(contents_in(&first).await, ["<h1>Cups</h1>", "<h1>Mugs</h1>"]);

    db::query!("UPDATE chats SET client_id = uid").update().await?;
    let second = start(&app, &user, &uid, &next[3], "forks").await;
    assert_eq!(contents_in(&second).await.last().unwrap(), "<h1>Bowls</h1>");
    let copied = settled(&app, &user, &second).await;
    assert_eq!(copied[2]["pointed"]["artifact"], copied[1]["artifacts"][0]["uid"]);
    assert_ne!(copied[2]["pointed"]["artifact"], page.as_str());
    Ok(())
}

#[laravel::test]
async fn an_artifact_leaves_the_versions_of_other_branches_behind(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "make a page").await;
    settled(&app, &user, &uid).await;
    let old = ask(&app, &user, &uid, "Second").await;
    let last = old[3]["id"].as_i64().unwrap();
    let dropped = db::query!(
        "INSERT INTO messages (chat_id, user_id, parent_id, role, content, status, created_at)
         SELECT chat_id, user_id, parent_id, role, content, status, created_at FROM messages WHERE id = {last} RETURNING id"
    )
    .insert_returning_id()
    .await?;
    for (number, words, message) in [(2, "Dropped", dropped), (3, "Kept", Some(last))] {
        db::query!(
            "INSERT INTO artifact_versions (artifact_id, number, content, note, author, message_id, created_at)
             SELECT id, {number}, {words}, '', 'Model', {message}, 1 FROM artifacts"
        )
        .insert()
        .await?;
    }

    let fork = start(&app, &user, &uid, &old[3], "forks").await;
    assert_eq!(contents_in(&fork).await, ["<h1>Cups</h1>", "Kept"]);
    let copied = settled(&app, &user, &fork).await;
    let again = start(&app, &user, &fork, &copied[1], "forks").await;
    assert_eq!(contents_in(&again).await, ["<h1>Cups</h1>"]);
    Ok(())
}

#[laravel::test]
async fn what_a_guest_keeps_private_stays_with_the_guest(app: Application) -> laravel::Result<()> {
    let (user, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let own = start_chat(&app, &guest, "make a page").await;
    let page = settled(&app, &guest, &own).await[1]["artifacts"][0]["uid"]
        .as_str()
        .unwrap()
        .to_owned();
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let (chat_id, guest_id, answer) = (id_of(&uid).await, guest.id, old[1]["id"].as_i64().unwrap());
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({chat_id}, {guest_id}, 'writer', 1)"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO artifact_versions (artifact_id, number, content, note, author, message_id, created_at)
         SELECT id, 2, 'Secret', '', 'Model', {answer}, 1 FROM artifacts"
    )
    .insert()
    .await?;

    let fork = start(&app, &user, &uid, &old[1], "forks").await;
    assert!(contents_in(&fork).await.is_empty());

    // A page of the guest shows a picture of this chat only while the guest is in it.
    let picture = BASE64_STANDARD.decode(PICTURE).unwrap();
    let file: Value = app
        .post("/files")
        .acting_as(&user)
        .attach("file", Attachment::from_data(picture, "cup.gif"))
        .await
        .assert_ok()
        .json();
    let file = file["uid"].as_str().unwrap();
    db::query!("INSERT INTO message_files (message_id, file_id) SELECT {answer}, id FROM files WHERE uid = {file}")
        .insert()
        .await?;
    let html = format!("<img src=\"file:{file}\">");
    db::query!("UPDATE artifact_versions SET content = {html}")
        .update()
        .await?;
    db::query!("UPDATE artifacts SET chat_id = {chat_id}").update().await?;
    let looks = async || {
        let page = app.get(format!("/artifacts/{page}/raw")).acting_as(&guest).await;
        page.assert_ok();
        String::from_utf8_lossy(page.bytes()).contains("data:image")
    };
    assert!(looks().await);
    db::query!("DELETE FROM chat_members").delete().await?;
    assert!(!looks().await);
    Ok(())
}

#[laravel::test]
async fn finds_of_the_owner_stay_hidden_when_the_fork_is_shared(app: Application) -> laravel::Result<()> {
    let (user, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    let answer = settled(&app, &user, &uid).await.remove(1);
    let (answer_id, own) = (
        answer["id"].as_i64().unwrap(),
        format!("{}/c/other", laravel::config().app.url.trim_end_matches('/')),
    );
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at)
         VALUES ({answer_id}, 1, {own}, 'My salary', 'Secret', 1), ({answer_id}, 2, 'https://example.com', 'News', 'Open', 1)"
    )
    .insert()
    .await?;

    let fork = start(&app, &user, &uid, &answer, "forks").await;
    let (fork_id, guest_id) = (id_of(&fork).await, guest.id);
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({fork_id}, {guest_id}, 'writer', 1)"
    )
    .insert()
    .await?;

    for (reader, titles) in [(&user, &["My salary", "News"][..]), (&guest, &["News"][..])] {
        let copied = settled(&app, reader, &fork).await.remove(1);
        let sources = copied["sources"].as_array().unwrap();
        assert!(sources.iter().map(|source| &source["title"]).eq(titles));
        let find = app
            .get(format!("/c/{fork}/messages/{}/sources/1", copied["id"]))
            .acting_as(reader)
            .await;
        if reader.id == user.id {
            find.assert_ok();
        } else {
            find.assert_not_found();
        }
    }
    Ok(())
}

#[laravel::test]
async fn a_report_stays_a_report_in_a_fork(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let model_id = connect_model().await;
    let uid = start_chat(&app, &user, "What do kilns cost?").await;
    let answer = settled(&app, &user, &uid).await.remove(1);
    let (answer_id, user_id) = (answer["id"].as_i64().unwrap(), user.id);
    let plan = json!({ "parts": ["Prices"] }).to_string();
    let research_id = db::query!(
        "INSERT INTO researches (answer_id, user_id, client_id, state, size, most_nano, report_nano, most_minutes,
           gather_model_id, write_model_id, plan, incomplete, created_at, finished_at)
         VALUES ({answer_id}, {user_id}, 'client-kilns', 'done', 'short', 1, 1, 1, {model_id}, {model_id},
           {plan}, 1, 1, 2) RETURNING id"
    )
    .insert_returning_id()
    .await?;
    db::query!(
        "INSERT INTO research_findings (research_id, seq, part, title, text, created_at)
         VALUES ({research_id}, 1, 1, 'Prices', 'About 900 euros', 1)"
    )
    .insert()
    .await?;

    let fork = start(&app, &user, &uid, &answer, "forks").await;

    // Links of a report lead only to its sources, and an incomplete one goes on from what was found.
    let copied = settled(&app, &user, &fork).await.remove(1);
    let research = &copied["research"];
    assert_eq!(
        (&research["state"], &research["incomplete"], &research["part"]),
        (&json!("done"), &json!(true), &json!(1))
    );
    Ok(())
}

#[laravel::test]
async fn words_of_other_people_stay_theirs_in_a_fork(app: Application) -> laravel::Result<()> {
    let (user, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &user, "First").await;
    settled(&app, &user, &uid).await;
    let (chat_id, guest_id) = (id_of(&uid).await, guest.id);
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({chat_id}, {guest_id}, 'writer', 1)"
    )
    .insert()
    .await?;
    let messages = ask(&app, &guest, &uid, "From Bob").await;

    let fork = start(&app, &user, &uid, &messages[3], "forks").await;

    let copied = settled(&app, &user, &fork).await;
    assert_eq!(copied[2]["user_id"], guest_id);
    assert!(chats::has_several_authors(id_of(&fork).await).await?);
    assert!(chats::has_strange_words(id_of(&fork).await).await?);
    // A free model learns from what it gets, and Bob did not agree to that.
    let handed = start(&app, &user, &uid, &messages[3], "handoffs").await;
    for uid in [&fork, &handed] {
        assert!(chats::has_words_of_others(id_of(uid).await).await?);
    }
    app.get(format!("/c/{fork}")).acting_as(&guest).await.assert_not_found();
    Ok(())
}

#[laravel::test]
async fn the_same_words_are_found_once_and_outlive_the_original(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    let uid = start_chat(&app, &user, "No discount on mugs").await;
    let old = settled(&app, &user, &uid).await;
    let first = start(&app, &user, &uid, &old[1], "forks").await;
    db::query!("UPDATE chats SET client_id = uid").update().await?;
    start(&app, &user, &uid, &old[1], "forks").await;
    // The titles have the same words as the messages.
    db::query!("UPDATE chats SET title = 'Chat', named = 1")
        .update()
        .await?;
    meanings::understand().await?;

    assert_eq!(found(&app, &user, "/search?q=discount").await, [uid.as_str()]);
    assert_eq!(found(&app, &user, "/search/meaning?q=cheaper").await, [uid.as_str()]);

    db::query!("UPDATE chats SET deleted_at = 1 WHERE uid = {uid}")
        .update()
        .await?;
    assert_eq!(found(&app, &user, "/search?q=discount").await, [first.as_str()]);
    assert_eq!(found(&app, &user, "/search/meaning?q=cheaper").await, [first.as_str()]);

    upkeep::empty_trash().await?;
    meanings::understand().await?;
    assert_eq!(found(&app, &user, "/search?q=discount").await, [first.as_str()]);
    assert_eq!(found(&app, &user, "/search/meaning?q=cheaper").await, [first]);
    let paid = db::query!("SELECT count(*) FROM usage_calls WHERE kind = 'embedding'")
        .scalar::<i64>()
        .await?;
    assert_eq!(paid, Some(1));
    Ok(())
}

#[laravel::test]
async fn a_fork_is_found_when_the_original_went_to_the_trash_first(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    let uid = start_chat(&app, &user, "No discount on mugs").await;
    let old = settled(&app, &user, &uid).await;
    let fork = start(&app, &user, &uid, &old[1], "forks").await;
    app.delete(format!("/c/{uid}"))
        .acting_as(&user)
        .await
        .assert_no_content();

    meanings::understand().await?;

    assert_eq!(found(&app, &user, "/search/meaning?q=cheaper").await, [fork]);
    Ok(())
}

#[laravel::test]
async fn a_folder_opens_what_its_fork_took_and_nothing_from_behind_a_border(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "make a page").await;
    let old = settled(&app, &user, &uid).await;
    let (chat_id, answer, user_id) = (id_of(&uid).await, old[1]["id"].as_i64().unwrap(), user.id);
    let folder = async |name: &str| {
        db::query!(
            "INSERT INTO folders (workspace_id, user_id, name, created_at)
             SELECT workspace_id, {user_id}, {name}, 1 FROM chats WHERE id = {chat_id} RETURNING id"
        )
        .insert_returning_id()
        .await
    };
    let (shop, home) = (folder("Shop").await?.unwrap(), folder("Home").await?.unwrap());
    let file = db::query!(
        "INSERT INTO files (uid, workspace_id, user_id, chat_id, name, mime, kind, origin, bytes, created_at)
         SELECT 'file', workspace_id, {user_id}, {chat_id}, 'a.txt', 'text/plain', 'text', 'upload', 1, 1 FROM chats WHERE id = {chat_id}
         RETURNING id"
    )
    .insert_returning_id()
    .await?
    .unwrap();
    db::query!("INSERT INTO message_files (message_id, file_id) VALUES ({answer}, {file})")
        .insert()
        .await?;
    let other = start_chat(&app, &user, "Second").await;
    db::query!("UPDATE chats SET folder_id = {shop}").update().await?;
    let fork = start(&app, &user, &uid, &old[1], "forks").await;
    db::query!("UPDATE chats SET folder_id = {home} WHERE id = {chat_id}")
        .update()
        .await?;
    let (other_id, fork_id) = (id_of(&other).await, id_of(&fork).await);

    assert!(folders::may_open_file(other_id, file).await?);

    let page = db::query!("SELECT id FROM artifacts WHERE chat_id = {fork_id}")
        .scalar::<i64>()
        .await?
        .unwrap();
    assert!(folders::may_open_artifact(other_id, page).await?);
    db::query!("UPDATE artifacts SET apart = 1 WHERE id = {page}")
        .update()
        .await?;
    assert!(!folders::may_open_artifact(other_id, page).await?);
    assert!(folders::may_open_artifact(fork_id, page).await?);
    Ok(())
}

#[laravel::test]
async fn a_fork_stays_behind_the_border_of_its_folder(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    app.post("/folders")
        .acting_as(&user)
        .json(json!({ "name": "Mugs" }))
        .await
        .assert_redirect();
    let folder = db::query!("SELECT id FROM folders").scalar::<i64>().await?.unwrap();
    let uid = start_chat(&app, &user, "No discount on mugs").await;
    let old = settled(&app, &user, &uid).await;
    db::query!("UPDATE chats SET folder_id = {folder}").update().await?;
    let inside = start(&app, &user, &uid, &old[1], "forks").await;
    // The old chat has left the folder, and its fork is still there.
    db::query!("UPDATE chats SET folder_id = NULL WHERE uid = {uid}")
        .update()
        .await?;
    meanings::understand().await?;
    let workspace_id = Seat::of(&user).await?.workspace_id;
    let find = async |shelf: meanings::Shelf| -> laravel::Result<Vec<Option<String>>> {
        let finds = meanings::find(user.id, &shelf, "cheaper", 5).await?;
        Ok(finds.into_iter().map(|(_, find)| find.chat_uid).collect())
    };

    assert_eq!(find(meanings::Shelf::Inside(folder)).await?, [Some(inside.clone())]);
    assert_eq!(
        find(meanings::Shelf::Common { workspace_id }).await?,
        [Some(uid.clone())]
    );

    folders::delete(folder).await?;
    let copied = settled(&app, &user, &inside).await;
    let later = start(&app, &user, &inside, &copied[1], "forks").await;
    db::query!("UPDATE chats SET deleted_at = 1 WHERE uid = {uid}")
        .update()
        .await?;
    let apart = db::query!("SELECT apart FROM chats WHERE uid = {later}")
        .scalar::<bool>()
        .await?;
    assert_eq!(apart, Some(true));
    assert!(find(meanings::Shelf::Common { workspace_id }).await?.is_empty());
    Ok(())
}

#[laravel::test]
async fn a_video_comes_into_the_fork_too(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("film-model", "video").await;
    let uid = start_chat(&app, &user, "make a video").await;
    let old = settled(&app, &user, &uid).await;
    let fork = start(&app, &user, &uid, &old[1], "forks").await;

    videos::collect().await?;

    let copied = settled(&app, &user, &fork).await;
    assert_eq!(copied[1]["files"][0]["kind"], "video");
    Ok(())
}

#[laravel::test]
async fn forks_stand_under_the_first_chat_of_their_line(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let main = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &main).await;
    let fork = start(&app, &user, &main, &old[1], "forks").await;
    let copied = settled(&app, &user, &fork).await;
    let second = start(&app, &user, &fork, &copied[1], "forks").await;
    let brief = start(&app, &user, &main, &old[1], "handoffs").await;
    let patch = async |uid: &str, change: Value| {
        app.patch(format!("/c/{uid}"))
            .acting_as(&user)
            .json(change)
            .await
            .assert_no_content();
    };
    let above = async |uid: &str| {
        under(&user)
            .await
            .into_iter()
            .find(|(found, _)| found == uid)
            .unwrap()
            .1
    };

    assert_eq!(above(&main).await, None);
    for uid in [&fork, &second, &brief] {
        assert_eq!(above(uid).await.as_ref(), Some(&main));
    }

    patch(&fork, json!({ "pinned": true })).await;
    assert_eq!(above(&fork).await, None);
    assert_eq!(above(&second).await.as_ref(), Some(&main));
    patch(&fork, json!({ "pinned": false })).await;

    patch(&main, json!({ "archived": true })).await;
    assert_eq!(above(&fork).await, None);
    assert_eq!(above(&second).await.as_ref(), Some(&fork));
    assert_eq!(above(&brief).await, None);
    patch(&main, json!({ "archived": false })).await;

    // A fork leaves alone, and the first chat takes along those that are still under it.
    let folder = db::query!(
        "INSERT INTO folders (workspace_id, user_id, name, instructions, created_at)
         SELECT workspace_id, user_id, 'Work', '', 0 FROM chats WHERE uid = {main} RETURNING id"
    )
    .insert_returning_id()
    .await?
    .unwrap();
    patch(&brief, json!({ "folder_id": folder })).await;
    assert_eq!(above(&brief).await, None);
    assert_eq!(above(&fork).await.as_ref(), Some(&main));
    patch(&main, json!({ "folder_id": folder })).await;
    for uid in [&fork, &second, &brief] {
        assert_eq!(above(uid).await.as_ref(), Some(&main));
    }
    let outside = db::query!("SELECT count(*) FROM chats WHERE folder_id IS NULL")
        .scalar::<i64>()
        .await?;
    assert_eq!(outside, Some(0));
    Ok(())
}

#[laravel::test]
async fn an_old_chat_comes_with_its_new_fork(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let main = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &main).await;
    let fork = start(&app, &user, &main, &old[1], "forks").await;
    db::query!("UPDATE chats SET updated_at = CASE uid WHEN {main} THEN 1 ELSE 121 END")
        .update()
        .await?;
    db::query!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 120)
         INSERT INTO chats (uid, workspace_id, user_id, client_id, title, web, created_at, updated_at)
         SELECT 'chat-' || i, workspace_id, user_id, 'many-' || i, 'Chat', 0, 0, 2 * i FROM n JOIN chats ON uid = {main}"
    )
    .insert()
    .await?;

    let listed = under(&user).await;
    assert_eq!(listed.len(), 101);
    let place = |uid: &str| listed.iter().position(|(found, _)| found == uid).unwrap();
    assert_eq!(place(&fork), place(&main) + 1);
    assert_eq!(listed[60].0, main);

    // The next portion begins after the last chat, so the old one must not be the last.
    db::query!("UPDATE chats SET updated_at = 43 WHERE uid = {fork}")
        .update()
        .await?;
    let listed = under(&user).await;
    assert_eq!(listed.last().unwrap().0, fork);
    assert_eq!(listed[99].0, main);
    Ok(())
}

/// The chats of the list, each with the one it stands under.
async fn under(user: &User) -> Vec<(String, Option<String>)> {
    let seat = Seat::of(user).await.unwrap();

    chats::list(user, &seat, chats::Shelf::Open)
        .await
        .unwrap()
        .into_iter()
        .map(|chat| (chat.uid, chat.under))
        .collect()
}

async fn found(app: &Application, user: &User, path: &str) -> Vec<String> {
    let hits: Value = app.get(path).acting_as(user).await.assert_ok().json();

    hits.as_array()
        .unwrap()
        .iter()
        .map(|hit| hit.get("uid").unwrap_or(&hit["chat_uid"]).as_str().unwrap().to_owned())
        .collect()
}

async fn contents_in(uid: &str) -> Vec<String> {
    let chat_id = id_of(uid).await;

    db::query!(
        "SELECT v.content FROM artifact_versions v JOIN artifacts a ON a.id = v.artifact_id WHERE a.chat_id = {chat_id} ORDER BY v.number"
    )
    .select_as::<String>()
    .await
    .unwrap()
}

async fn start(app: &Application, user: &User, uid: &str, message: &Value, kind: &str) -> String {
    let created: Value = app
        .post(format!("/c/{uid}/messages/{}/{kind}", message["id"]))
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{kind}-{}", message["id"]) }))
        .await
        .assert_ok()
        .json();

    created["uid"].as_str().unwrap().to_owned()
}

async fn ask(app: &Application, user: &User, uid: &str, text: &str) -> Vec<Value> {
    app.post(format!("/c/{uid}/messages"))
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{}", &text[text.len().saturating_sub(40)..]), "content": text }))
        .await
        .assert_no_content();

    settled(app, user, uid).await
}

async fn show(app: &Application, user: &User, uid: &str) -> AssertablePage {
    app.get(format!("/c/{uid}")).acting_as(user).await.assert_inertia()
}

async fn id_of(uid: &str) -> i64 {
    db::query!("SELECT id FROM chats WHERE uid = {uid}")
        .scalar::<i64>()
        .await
        .unwrap()
        .unwrap()
}
