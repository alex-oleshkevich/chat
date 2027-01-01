use std::io::{Cursor, Write};

use crate::support::{bill, connect_model, person, settled, start_chat};
use app::actions::{connectors, plans, web};
use app::models::{Seat, User};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use calamine::{Data, Reader};
use laravel::db;
use laravel::http::client;
use laravel::testing::TestResponse;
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
async fn a_service_needs_no_name(app: Application) {
    let user = person("ann@example.com").await;

    let refused = app
        .post("/connections")
        .acting_as(&user)
        .json(json!({ "url": "http://localhost/mcp", "name": "" }))
        .await
        .assert_unprocessable()
        .json();

    assert!(refused["errors"]["name"].is_null(), "{refused}");
}

#[laravel::test]
async fn a_table_leaves_with_its_results(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let sheet = json!({ "sheets": [{ "name": "Prices", "rows": [["Mug", 2, "=B1*10"]] }] }).to_string();
    let wish = json!({ "kind": "sheet", "title": "Prices", "content": sheet });
    let uid = start_chat(&app, &user, &format!("please create_artifact {wish}")).await;
    let artifact = settled(&app, &user, &uid).await[1]["artifacts"][0]["uid"]
        .as_str()
        .unwrap()
        .to_owned();
    let download = async |counted: Value| {
        app.post(format!("/artifacts/{artifact}/download"))
            .acting_as(&user)
            .json(json!({ "version": 1, "counted": counted }))
            .await
    };

    let file = download(json!([[[null, null, 20]]])).await.assert_ok().bytes().to_vec();
    let mut book = calamine::open_workbook_auto_from_rs(Cursor::new(file)).unwrap();
    assert_eq!(
        book.worksheet_range("Prices").unwrap().get((0, 2)),
        Some(&Data::Float(20.0))
    );
    download(json!("nothing")).await.assert_unprocessable();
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

async fn ask(app: &Application, user: &User, text: &str, depth: &str) -> TestResponse {
    app.post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{text}"), "content": text, "depth": depth }))
        .await
}

#[laravel::test]
async fn only_a_model_that_can_think_is_asked_to(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let model = connect_model().await;
    for (thinks, text, answer) in [
        (false, "A hard one", "Hello world after 1 turns"),
        (true, "A harder one", "Hello with effort world after 1 turns"),
    ] {
        db::query!("UPDATE ai_models SET thinks = {thinks} WHERE id = {model}")
            .update()
            .await?;
        let chat: Value = ask(&app, &user, text, "think").await.assert_ok().json();
        let messages = settled(&app, &user, chat["uid"].as_str().unwrap()).await;

        assert_eq!(messages[0]["depth"], "think");
        assert_eq!(messages[1]["content"], answer);
    }
    Ok(())
}

#[laravel::test]
async fn thoughts_leave_room_for_words_at_the_usual_depth(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    db::query!("UPDATE platform SET trial_nano = 3000000000")
        .update()
        .await?;
    for (most, client, answer) in [
        (4_000, "short", "Hello with few thoughts world after 1 turns"),
        (32_000, "long", "Hello world after 1 turns"),
    ] {
        db::query!("UPDATE ai_models SET thinks = true, max_output_tokens = {most}")
            .update()
            .await?;
        let text = format!("Nine thousand words, {client}");
        let chat: Value = ask(&app, &user, &text, "usual").await.assert_ok().json();
        let messages = settled(&app, &user, chat["uid"].as_str().unwrap()).await;

        assert_eq!(messages[1]["content"], answer);
    }
    Ok(())
}

/// What the computer sends back: an archive in base64 between the marks of the stream.
fn parcel(parts: &[(&str, &[u8])]) -> String {
    let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in parts {
        archive
            .start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        archive.write_all(bytes).unwrap();
    }
    let archive = BASE64_STANDARD.encode(archive.finish().unwrap().into_inner());

    format!("\x01{archive}\x03\0")
}

#[laravel::test]
async fn a_program_prints_and_gives_files_to_the_person(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let token = laravel::crypt::encrypt_string("test-token")?;
    db::query!("UPDATE platform SET computers_enabled = true, sprites_token = {token}")
        .update()
        .await?;
    db::query!("UPDATE plans SET computer_hours = 1 WHERE id = 1")
        .update()
        .await?;
    plans::give(user.id, &plans::find(1).await?).await?;
    let made = parcel(&[("exit", b"0"), ("said", b"5"), ("out/../sum.csv", b"sum\n5\n")]);
    let _api = client::fake()
        .with("https://api.sprites.dev/v1/sprites/*/exec*", made)
        .with("https://api.sprites.dev/v1/sprites/*/stop", 200)
        .with(
            "https://api.sprites.dev/v1/sprites*",
            json!({ "url_settings": { "auth": "sprite" } }),
        )
        .prevent_stray_requests()
        .allow_stray_requests(["http://127.0.0.1*"]);

    let uid = start_chat(&app, &user, "count the prices").await;
    let answer = settled(&app, &user, &uid).await[1].clone();

    assert_eq!(answer["status"], "done", "{answer}");
    let step = &answer["steps"][0];
    assert_eq!((&step["tool"], &step["status"]), (&json!("run_code"), &json!("done")));
    assert_eq!(step["title"], "Adds the prices");
    assert_eq!(step["detail"], json!({ "code": "print(2 + 3)", "output": "5" }));
    assert_eq!(answer["files"][0]["name"], "sum.csv");
    let file = answer["files"][0]["uid"].as_str().unwrap();
    let download = app.get(format!("/files/{file}")).acting_as(&user).await;
    assert_eq!(download.text(), "sum\n5\n");
    Ok(())
}
