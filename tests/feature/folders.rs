use std::io::{Cursor, Read};

use app::actions::folders::FolderMemory;
use app::actions::memory::Memory;
use app::actions::{loops, meanings, upkeep};
use app::models::{Seat, User};
use app::support::clock::{DAY_MS, now_ms};
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{add_model, connect_model, person, settled, told};

/// The word that must stay in its folder.
const SECRET: &str = "Zanzibar";

async fn folder(app: &Application, user: &User, name: &str) -> i64 {
    app.post("/folders")
        .acting_as(user)
        .json(json!({ "name": name }))
        .await
        .assert_redirect();

    db::query!("SELECT max(id) FROM folders")
        .scalar()
        .await
        .unwrap()
        .unwrap()
}

/// Asks in a new chat of this folder, or of none, and waits for the answer.
async fn ask(app: &Application, user: &User, folder: Option<i64>, text: &str) -> String {
    let count = db::query!("SELECT count(*) FROM chats").scalar::<i64>().await.unwrap();
    let created: Value = app
        .post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{count:?}"), "content": text, "folder_id": folder }))
        .await
        .assert_ok()
        .json();
    let uid = created["uid"].as_str().unwrap().to_owned();
    settled(app, user, &uid).await;

    uid
}

async fn ask_again(app: &Application, user: &User, uid: &str, text: &str) {
    app.post(format!("/c/{uid}/messages"))
        .acting_as(user)
        .json(json!({ "client_id": format!("again-{text}").chars().take(60).collect::<String>(), "content": text }))
        .await
        .assert_no_content();
    settled(app, user, uid).await;
}

async fn knows(app: &Application, user: &User, folder: Option<i64>, text: &str) -> bool {
    told().await;
    ask(app, user, folder, text).await;

    told().await.contains(SECRET)
}

async fn remember(app: &Application, user: &User, folder: i64) {
    let line = format!(r#"please remember {{"text":"{SECRET} pays late"}}"#);

    ask(app, user, Some(folder), &line).await;
}

async fn common(user: &User) -> String {
    Memory::of(user, &Seat::of(user).await.unwrap()).await.unwrap().text
}

async fn patch(app: &Application, user: &User, uid: &str, folder: i64) -> TestResponse {
    app.patch(format!("/c/{uid}"))
        .acting_as(user)
        .json(json!({ "folder_id": folder }))
        .await
}

async fn upload(app: &Application, user: &User, words: &str) -> String {
    let file: Value = app
        .post("/files")
        .acting_as(user)
        .attach("file", Attachment::from_data(words.as_bytes().to_vec(), "prices.txt"))
        .await
        .assert_ok()
        .json();

    file["uid"].as_str().unwrap().to_owned()
}

const LOOK_BACK: &str = r#"please search_past {"query":"cheap"}"#;

#[laravel::test]
async fn what_is_remembered_in_a_folder_stays_in_it(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let (shop, home) = (folder(&app, &user, "Shop").await, folder(&app, &user, "Home").await);

    remember(&app, &user, shop).await;

    assert_eq!(FolderMemory::of(shop).await?.text, "Zanzibar pays late");
    assert_eq!(common(&user).await, "");
    assert!(knows(&app, &user, Some(shop), "Who pays?").await);
    assert!(!knows(&app, &user, Some(home), "Who pays?").await);
    assert!(!knows(&app, &user, None, "Who pays?").await);

    ask(&app, &user, None, r#"please remember {"text":"Has a cat"}"#).await;
    assert_eq!(common(&user).await, "Has a cat");
    ask(
        &app,
        &user,
        Some(home),
        r#"please forget {"text":"Zanzibar pays late"}"#,
    )
    .await;
    assert_eq!(FolderMemory::of(shop).await?.text, "Zanzibar pays late");
    ask(
        &app,
        &user,
        Some(shop),
        r#"please forget {"text":"Zanzibar pays late"}"#,
    )
    .await;
    assert_eq!(FolderMemory::of(shop).await?.text, "");
    Ok(())
}

#[laravel::test]
async fn a_folder_sees_the_memory_for_all_chats_until_it_is_closed(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let shop = folder(&app, &user, "Shop").await;
    app.put("/settings/memory")
        .acting_as(&user)
        .json(json!({ "text": "Zanzibar is my cat", "instructions": "Answer briefly", "updated_at": 0 }))
        .await
        .assert_ok();
    assert!(knows(&app, &user, Some(shop), "Who is it?").await);

    let known: Value = app
        .get(format!("/folders/{shop}/memory"))
        .acting_as(&user)
        .await
        .assert_ok()
        .json();
    let close =
        json!({ "name": "Shop", "memory": "Sells cups", "sees_common": false, "memory_at": known["updated_at"] });
    app.put(format!("/folders/{shop}"))
        .acting_as(&user)
        .json(close.clone())
        .await
        .assert_redirect();

    told().await;
    ask(&app, &user, Some(shop), "Who is it?").await;
    let words = told().await;
    assert!(!words.contains(SECRET));
    assert!(words.contains("Sells cups") && words.contains("Answer briefly"));

    // The page was open while a chat added a line.
    app.put(format!("/folders/{shop}"))
        .acting_as(&user)
        .json(close)
        .await
        .assert_status(422);
    app.put(format!("/folders/{shop}"))
        .acting_as(&user)
        .json(json!({ "name": "Cups" }))
        .await
        .assert_redirect();
    assert_eq!(FolderMemory::of(shop).await?.text, "Sells cups");

    let stranger = person("bob@example.com").await;
    app.get(format!("/folders/{shop}/memory"))
        .acting_as(&stranger)
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn a_model_does_not_find_chats_and_files_over_the_border(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    let (shop, home) = (folder(&app, &user, "Shop").await, folder(&app, &user, "Home").await);
    let put = upload(&app, &user, "The price in Zanzibar is 12").await;
    let address = format!("/folders/{shop}/files/{put}");
    app.put(&address).acting_as(&user).await.assert_no_content();
    meanings::understand().await?;

    assert!(knows(&app, &user, Some(shop), LOOK_BACK).await);
    assert!(!knows(&app, &user, Some(home), LOOK_BACK).await);
    assert!(!knows(&app, &user, None, LOOK_BACK).await);
    // Taken out of the folder, it is still not for everybody.
    app.delete(&address).acting_as(&user).await.assert_no_content();
    assert!(!knows(&app, &user, None, LOOK_BACK).await);

    ask(&app, &user, Some(shop), "No discount for Zanzibar").await;
    meanings::understand().await?;
    assert!(knows(&app, &user, Some(shop), LOOK_BACK).await);
    assert!(!knows(&app, &user, Some(home), LOOK_BACK).await);
    assert!(!knows(&app, &user, None, LOOK_BACK).await);

    // The person looks through their own things.
    let found: Value = app
        .get("/search/meaning?q=cheap")
        .acting_as(&user)
        .await
        .assert_ok()
        .json();
    assert!(found.to_string().contains(SECRET));
    app.get("/search?q=zanzibar")
        .acting_as(&user)
        .await
        .assert_json_count(1);
    Ok(())
}

#[laravel::test]
async fn the_address_of_a_file_does_not_open_the_border(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let shop = folder(&app, &user, "Shop").await;
    let file = upload(&app, &user, "The price in Zanzibar is 12").await;
    app.put(format!("/folders/{shop}/files/{file}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    let page = r#"please create_artifact {"kind":"document","title":"Cups","content":"To Zanzibar"}"#;
    ask(&app, &user, Some(shop), page).await;
    let page = db::query!("SELECT uid FROM artifacts")
        .scalar::<String>()
        .await?
        .unwrap();

    for wish in [
        format!(r#"please read_file {{"file":"{file}"}}"#),
        format!(r#"please read_artifact {{"artifact":"{page}"}}"#),
    ] {
        assert!(knows(&app, &user, Some(shop), &wish).await, "{wish}");
        assert!(!knows(&app, &user, None, &wish).await, "{wish}");
    }
    Ok(())
}

async fn run_loop(user: &User) -> laravel::Result<()> {
    let uid = db::query!("SELECT uid FROM loops").scalar::<String>().await?.unwrap();
    loops::run_now(&loops::find(user, &uid).await?, false).await?;
    for _ in 0..200 {
        loops::tick().await?;
        let open = db::query!("SELECT count(*) FROM loop_runs WHERE status = 'running'")
            .scalar::<i64>()
            .await?;
        if open == Some(0) {
            return Ok(());
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }

    panic!("the task never finished");
}

#[laravel::test]
async fn a_task_ordered_in_a_folder_stays_in_it(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let shop = folder(&app, &user, "Shop").await;
    remember(&app, &user, shop).await;
    let task = json!({
        "title": "Debts", "prompt": r#"please remember {"text":"Zanzibar has paid"}"#, "only_changes": false,
        "cadence": { "every": "day", "time": "08:00", "weekdays": [], "month_day": 1 },
    });
    ask(&app, &user, Some(shop), &format!("please plan_loop {task}")).await;

    told().await;
    run_loop(&user).await?;

    assert!(told().await.contains("Zanzibar pays late"));
    assert_eq!(
        FolderMemory::of(shop).await?.text,
        "Zanzibar pays late\nZanzibar has paid"
    );
    assert_eq!(common(&user).await, "");
    assert!(!knows(&app, &user, None, "Who has paid?").await);

    // Without its folder the task goes on, but nobody is there to say that all chats may know this.
    app.delete(format!("/folders/{shop}"))
        .acting_as(&user)
        .await
        .assert_redirect();
    run_loop(&user).await?;
    assert_eq!(common(&user).await, "");
    Ok(())
}

#[laravel::test]
async fn a_moved_chat_leaves_the_memory_in_the_folder(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let (shop, home) = (folder(&app, &user, "Shop").await, folder(&app, &user, "Home").await);
    remember(&app, &user, shop).await;
    let uid = ask(&app, &user, Some(shop), "Who pays?").await;

    for place in [home, 0] {
        patch(&app, &user, &uid, place).await.assert_successful();
        told().await;
        ask_again(&app, &user, &uid, &format!("And now, {place}?")).await;
        assert!(!told().await.contains(SECRET));
    }

    // An answer that knows the memory of a folder does not travel with the chat.
    patch(&app, &user, &uid, shop).await.assert_successful();
    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-silent", "content": "be silent" }))
        .await
        .assert_no_content();
    patch(&app, &user, &uid, 0).await.assert_status(409);
    app.delete(format!("/folders/{shop}"))
        .acting_as(&user)
        .json(json!({}))
        .await
        .assert_status(422);
    Ok(())
}

#[laravel::test]
async fn a_deleted_folder_does_not_open_its_chats_to_others(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    let shop = folder(&app, &user, "Shop").await;
    remember(&app, &user, shop).await;
    let put = upload(&app, &user, "The price in Zanzibar is 12").await;
    app.put(format!("/folders/{shop}/files/{put}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    let attached = upload(&app, &user, "A cheap hotel in Zanzibar").await;
    let created: Value = app
        .post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-hotel", "content": "A discount in Zanzibar?", "folder_id": shop, "files": [attached] }))
        .await
        .assert_ok()
        .json();
    let uid = created["uid"].as_str().unwrap();
    settled(&app, &user, uid).await;
    meanings::understand().await?;

    app.delete(format!("/folders/{shop}"))
        .acting_as(&user)
        .await
        .assert_redirect();

    app.get(format!("/c/{uid}")).acting_as(&user).await.assert_ok();
    assert!(!knows(&app, &user, None, "Who pays?").await);
    assert!(!knows(&app, &user, None, LOOK_BACK).await);

    // The trash is emptied: the chat is gone, and its file is still not for everybody.
    let long_ago = now_ms() - 31 * DAY_MS;
    db::query!("UPDATE chats SET deleted_at = {long_ago} WHERE uid = {uid}")
        .update()
        .await?;
    upkeep::empty_trash().await?;
    assert!(!knows(&app, &user, None, LOOK_BACK).await);
    let wish = format!(r#"please read_file {{"file":"{attached}"}}"#);
    assert!(!knows(&app, &user, None, &wish).await);
    Ok(())
}

#[laravel::test]
async fn guests_carry_nothing_out_of_a_shared_chat_of_a_folder(app: Application) -> laravel::Result<()> {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    add_model("meaner", "embedding").await;
    let shop = folder(&app, &owner, "Shop").await;
    remember(&app, &owner, shop).await;
    let uid = ask(&app, &owner, Some(shop), "A discount for the hotel?").await;
    let open = ask(&app, &owner, None, "What about cups?").await;
    let guest_id = guest.id;
    db::query!("INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {guest_id}, 'writer', 1 FROM chats WHERE uid IN ({uid}, {open})")
        .insert()
        .await?;

    told().await;
    ask_again(&app, &guest, &uid, "Who pays late?").await;
    let words = told().await;
    assert!(!words.contains(SECRET), "the memory of the folder is not for guests");
    for tool in ["remember", "forget", "plan_loop", "search_past"] {
        assert!(!words.contains(&format!(r#""name":"{tool}""#)), "{tool}");
    }
    ask_again(&app, &guest, &open, "And a cup for me?").await;
    assert!(told().await.contains(r#""name":"remember""#));

    ask_again(&app, &guest, &uid, "The price for Zanzibar is 12").await;
    meanings::understand().await?;
    assert!(!knows(&app, &guest, None, LOOK_BACK).await);
    assert_eq!(common(&guest).await, "");
    Ok(())
}

#[laravel::test]
async fn the_summary_of_a_long_chat_stays_in_its_folder(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    let shop = folder(&app, &user, "Shop").await;
    let uid = ask(&app, &user, Some(shop), "A discount in Zanzibar?").await;
    for name in ["second", "third", "fourth"] {
        ask_again(&app, &user, &uid, &format!("{name}: {}", "cups ".repeat(9_000))).await;
    }
    let mut summary = None;
    for _ in 0..200 {
        summary = db::query!("SELECT text FROM summaries").scalar::<String>().await?;
        if summary.is_some() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let summary = summary.expect("the long chat was summed up");
    meanings::understand().await?;

    told().await;
    ask_again(&app, &user, &uid, "What did we decide?").await;
    assert!(told().await.contains(&summary));
    ask(&app, &user, None, LOOK_BACK).await;
    let words = told().await;
    assert!(!words.contains(&summary) && !words.contains(SECRET));
    Ok(())
}

#[laravel::test]
async fn the_archive_keeps_the_memory_of_a_folder_apart(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let shop = folder(&app, &user, "Shop").await;
    remember(&app, &user, shop).await;
    ask(&app, &user, None, r#"please remember {"text":"Has a cat"}"#).await;

    let response = app.get("/export").acting_as(&user).await;
    let mut archive = zip::ZipArchive::new(Cursor::new(response.assert_ok().bytes().to_vec())).unwrap();
    let mut read = |ending: &str| {
        let name = archive
            .file_names()
            .map(|name| name.unwrap().into_owned())
            .find(|name| name.ends_with(ending))
            .unwrap();
        let mut text = String::new();
        archive.by_name(&name).unwrap().read_to_string(&mut text).unwrap();

        text
    };

    assert!(read(" Shop.md").contains("Zanzibar pays late"));
    assert_eq!(read("Memory.md"), "Has a cat");
}
