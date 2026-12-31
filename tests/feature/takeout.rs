use std::io::{Cursor, Read};

use app::actions::plans;
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{connect_model, person, settled, start_chat};

fn old_chats() -> Value {
    json!({ "from": "ChatGPT", "chats": [{
        "id": "abc", "title": "Old talk",
        "messages": [
            { "asked": true, "text": "What is a kiln?", "at": 1_700_000_000_000_i64 },
            { "asked": false, "text": "A very hot oven.", "at": 1_700_000_001_000_i64 },
        ],
    }] })
}

#[laravel::test]
async fn chats_of_another_service_come_once(app: Application) {
    let user = person("ann@example.com").await;

    for added in [1, 0] {
        let answer: Value = app
            .post("/import")
            .json(old_chats())
            .acting_as(&user)
            .await
            .assert_ok()
            .json();
        assert_eq!(answer["added"], added);
    }

    let hits: Value = app.get("/search?q=kiln").acting_as(&user).await.assert_ok().json();
    let uid = hits[0]["uid"].as_str().unwrap();
    let messages = settled(&app, &user, uid).await;
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[1]["content"], "A very hot oven.");
    assert_eq!(messages[1]["model_name"], "ChatGPT");
}

#[laravel::test]
async fn everything_leaves_in_one_archive(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "make a page").await;
    settled(&app, &user, &uid).await;
    let stranger = person("bob@example.com").await;
    start_chat(&app, &stranger, "secret of bob").await;
    app.put(format!("/drafts/{uid}"))
        .acting_as(&user)
        .json(json!({ "content": "Half a question", "version": 0 }))
        .await
        .assert_ok();
    app.post(format!("/c/{uid}/queue?paused=true"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-later", "content": "Ask later" }))
        .await
        .assert_ok();

    let response = app.get("/export").acting_as(&user).await;
    response.assert_ok();
    let mut archive = zip::ZipArchive::new(Cursor::new(response.bytes().to_vec())).unwrap();

    let names: Vec<String> = archive.file_names().map(|name| name.unwrap().into_owned()).collect();
    assert_eq!(
        names,
        [
            "chats/0001 make a page.md",
            "chats-json/0002 make a page.json",
            "made-here/0003 Cups.html",
            "Not sent yet.md"
        ]
    );
    let mut page = String::new();
    archive
        .by_name("made-here/0003 Cups.html")
        .unwrap()
        .read_to_string(&mut page)
        .unwrap();
    assert_eq!(page, "<h1>Cups</h1>");
    let mut unsent = String::new();
    archive
        .by_name("Not sent yet.md")
        .unwrap()
        .read_to_string(&mut unsent)
        .unwrap();
    assert_eq!(
        unsent,
        "# make a page\n\nAsk later\n\n# make a page\n\nHalf a question\n\n"
    );
}

#[laravel::test]
async fn a_chat_that_came_halfway_is_brought_anew(app: Application) {
    let user = person("ann@example.com").await;
    let bring = async || -> Value {
        app.post("/import")
            .json(old_chats())
            .acting_as(&user)
            .await
            .assert_ok()
            .json()
    };
    bring().await;
    db::query!("UPDATE chats SET head_id = NULL, deleted_at = 1")
        .update()
        .await
        .unwrap();

    assert_eq!(bring().await["added"], 1);
    let hits: Value = app.get("/search?q=kiln").acting_as(&user).await.assert_ok().json();
    let messages = settled(&app, &user, hits[0]["uid"].as_str().unwrap()).await;
    assert_eq!(messages.len(), 2);
}

#[laravel::test]
async fn a_chat_without_a_name_is_brought(app: Application) {
    let user = person("ann@example.com").await;
    let mut chats = old_chats();
    chats["chats"][0]["title"] = json!("");

    let answer: Value = app
        .post("/import")
        .json(chats)
        .acting_as(&user)
        .await
        .assert_ok()
        .json();

    assert_eq!(answer["added"], 1);
}

#[laravel::test]
async fn a_full_quota_takes_no_import_and_no_new_version(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "make a page").await;
    settled(&app, &user, &uid).await;
    let artifact = db::query!("SELECT uid FROM artifacts")
        .scalar::<String>()
        .await?
        .unwrap();
    db::query!("UPDATE platform SET trial_files_bytes = 0").update().await?;

    app.post("/import")
        .acting_as(&user)
        .json(old_chats())
        .await
        .assert_status(402);
    app.post(format!("/artifacts/{artifact}/versions"))
        .acting_as(&user)
        .json(json!({ "content": "<h1>Mugs</h1>" }))
        .await
        .assert_status(402);
    Ok(())
}

#[laravel::test]
async fn brought_chats_and_versions_take_room(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    app.post("/import").acting_as(&user).json(old_chats()).await.assert_ok();
    let uid = start_chat(&app, &user, "make a page").await;
    settled(&app, &user, &uid).await;
    let taken = ["What is a kiln?", "A very hot oven.", "<h1>Cups</h1>"].map(str::len);
    let taken = i64::try_from(taken.iter().sum::<usize>())?;
    db::query!("UPDATE platform SET trial_files_bytes = {taken}")
        .update()
        .await?;

    plans::check_space(user.id, 0).await?;
    let refused = plans::check_space(user.id, 1).await.unwrap_err();

    assert_eq!(refused.status(), 402);
    Ok(())
}
