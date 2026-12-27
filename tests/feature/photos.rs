use crate::support::{PICTURE, add_model, connect_model, person};
use app::models::User;
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::db;
use laravel::http::client::{self, Attachment};
use laravel::testing::prelude::*;
use serde_json::Value;

async fn photo(app: &Application, user: &User) -> String {
    let picture = BASE64_STANDARD.decode(PICTURE).unwrap();
    let file: Value = app
        .post("/files")
        .acting_as(user)
        .attach("file", Attachment::from_data(picture, "cup.gif"))
        .await
        .assert_ok()
        .json();

    file["uid"].as_str().unwrap().to_owned()
}

async fn held() -> String {
    db::query!("SELECT status FROM usage_calls WHERE kind = 'image'")
        .scalar()
        .await
        .unwrap()
        .unwrap()
}

#[laravel::test]
async fn a_picture_may_take_longer_than_usual_requests(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("painter", "image").await;
    let photo = photo(&app, &user).await;

    let made: Value = app
        .post(format!("/photo/{photo}"))
        .acting_as(&user)
        .form([("change", "background"), ("words", "a detailed forest")])
        .await
        .assert_ok()
        .json();

    assert_eq!(made["origin"], "edited", "{made}");
}

#[laravel::test]
async fn an_empty_picture_costs_nothing(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("painter", "image").await;
    let photo = photo(&app, &user).await;
    let _provider = client::fake().with("*/images", json!({ "data": [] }));

    app.post(format!("/photo/{photo}"))
        .acting_as(&user)
        .form([("change", "background"), ("words", "a forest")])
        .await
        .assert_unprocessable();
    assert_eq!(held().await, "void");
}

#[laravel::test]
async fn a_lost_connection_is_told_in_plain_words(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("painter", "image").await;
    let photo = photo(&app, &user).await;
    let _provider = client::fake().with("*/images", client::failed_connection());

    app.post(format!("/photo/{photo}"))
        .acting_as(&user)
        .header("accept", "application/json")
        .form([("change", "background"), ("words", "a forest")])
        .await
        .assert_unprocessable()
        .assert_see("The model does not respond.");
    assert_eq!(held().await, "void");
}
