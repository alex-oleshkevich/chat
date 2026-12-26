use app::models::User;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

use crate::support::{connect_model, person, settled, start_chat};

const LOGO: &str = "data:image/png;base64,iVBORw0KGgo=";

fn brand(logo: &str) -> Value {
    json!({
        "main": "#1144ee", "accent": "", "words": "", "background": "", "font": "serif",
        "voice": "Warm and short.", "logo": logo,
    })
}

async fn page(app: &Application, user: &User) -> String {
    connect_model().await;
    let chat = start_chat(app, user, "make a page").await;

    settled(app, user, &chat).await[1]["artifacts"][0]["uid"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[laravel::test]
async fn a_wish_changes_one_element(app: Application) {
    let user = person("ann@example.com").await;
    let uid = page(&app, &user).await;

    let changed = app
        .post(format!("/artifacts/{uid}/element"))
        .json(json!({ "html": "<h1>Cups</h1>", "wish": "bigger" }))
        .acting_as(&user)
        .await
        .assert_ok()
        .json();

    assert_eq!(changed["html"], "<h1>Bigger</h1>");

    let stranger = person("bob@example.com").await;
    app.post(format!("/artifacts/{uid}/element"))
        .json(json!({ "html": "<h1>Cups</h1>", "wish": "bigger" }))
        .acting_as(&stranger)
        .await
        .assert_not_found();
}

#[laravel::test]
async fn a_logo_stands_in_pages_by_name(app: Application) {
    let user = person("ann@example.com").await;
    let uid = page(&app, &user).await;
    app.put("/settings/brand")
        .json(brand(LOGO))
        .acting_as(&user)
        .await
        .assert_no_content();

    let saved = app
        .post(format!("/artifacts/{uid}/versions"))
        .json(json!({ "content": format!("<img src=\"{LOGO}\">") }))
        .acting_as(&user)
        .await
        .assert_ok()
        .json();
    assert_eq!(saved["artifact"]["content"], "<img src=\"brand:logo\">");
    assert_eq!(saved["brand"], json!(["#1144ee"]));

    let raw = app.get(format!("/artifacts/{uid}/raw")).acting_as(&user).await;
    assert!(raw.text().contains(LOGO));
}

#[laravel::test]
async fn a_brand_takes_only_colors_and_pictures(app: Application) {
    let user = person("ann@example.com").await;

    app.put("/settings/brand")
        .json(brand("https://example.com/logo.png"))
        .acting_as(&user)
        .await
        .assert_unprocessable();
    let mut wrong = brand("");
    wrong["main"] = json!("red; }");
    app.put("/settings/brand")
        .json(&wrong)
        .acting_as(&user)
        .await
        .assert_unprocessable();
}

#[laravel::test]
async fn comments_stay_at_their_place(app: Application) {
    let user = person("ann@example.com").await;
    let uid = page(&app, &user).await;
    let comments = format!("/artifacts/{uid}/comments");

    app.post(&comments)
        .json(json!({ "text": "Too small", "place": "body>:nth-child(2)" }))
        .acting_as(&user)
        .await
        .assert_no_content();
    app.post(&comments)
        .json(json!({ "text": "Bad", "place": "body, script" }))
        .acting_as(&user)
        .await
        .assert_unprocessable();
    let opened = app.get(format!("/artifacts/{uid}")).acting_as(&user).await.json();
    let comment = &opened["comments"][0];
    assert_eq!(comment["text"], "Too small");

    let stranger = person("bob@example.com").await;
    let one = format!("{comments}/{}", comment["id"]);
    app.delete(&one).acting_as(&stranger).await.assert_not_found();
    app.delete(&one).acting_as(&user).await.assert_no_content();
}
