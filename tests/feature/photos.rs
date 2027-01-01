use crate::support::{PICTURE, add_model, connect_model, person, settled, told};
use app::actions::files::{self, Origin};
use app::models::Seat;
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

async fn upload(app: &Application, user: &User, name: &str, bytes: Vec<u8>) -> Value {
    app.post("/files")
        .acting_as(user)
        .attach("file", Attachment::from_data(bytes, name))
        .await
        .assert_ok()
        .json()
}

/// A PDF whose only page has a gray square and no text.
fn scan() -> Vec<u8> {
    let drawing = "0.5 g 20 20 100 100 re f";
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Contents 4 0 R /Resources << >> >>".to_owned(),
        format!("<< /Length {} >>\nstream\n{drawing}\nendstream", drawing.len()),
    ];
    let mut pdf = "%PDF-1.4\n".to_owned();
    let mut table = "0000000000 65535 f \n".to_owned();
    for (place, object) in objects.iter().enumerate() {
        table += &format!("{:010} 00000 n \n", pdf.len());
        pdf += &format!("{} 0 obj\n{object}\nendobj\n", place + 1);
    }
    let start = pdf.len();
    pdf += &format!("xref\n0 5\n{table}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n");

    pdf.into_bytes()
}

async fn ask_about(app: &Application, user: &User, file: &Value) -> String {
    let chat: Value = app
        .post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": "client-one", "content": "What is it?", "files": [file["uid"]] }))
        .await
        .assert_ok()
        .json();

    settled(app, user, chat["uid"].as_str().unwrap()).await[1]["content"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[laravel::test]
async fn a_photo_of_an_iphone_becomes_a_picture_everybody_opens(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    db::query!("UPDATE ai_models SET sees_images = true")
        .update()
        .await
        .unwrap();

    let file = upload(&app, &user, "IMG_1.HEIC", include_bytes!("support/photo.heic").to_vec()).await;

    assert_eq!(file["name"], "IMG_1.jpg", "{file}");
    assert_eq!((&file["kind"], &file["width"]), (&json!("image"), &json!(64)));
    assert!(ask_about(&app, &user, &file).await.contains("sees 1 pictures"));
}

#[laravel::test]
async fn a_broken_photo_of_an_iphone_is_told_apart(app: Application) {
    let user = person("ann@example.com").await;
    let half = include_bytes!("support/photo.heic")[..400].to_vec();

    let file = upload(&app, &user, "IMG_1.HEIC", half).await;

    assert_eq!(
        (&file["name"], &file["note"]),
        (&json!("IMG_1.HEIC"), &json!("no_text"))
    );
}

#[laravel::test]
async fn a_scan_reaches_the_model_as_pictures(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    db::query!("UPDATE ai_models SET sees_images = true")
        .update()
        .await
        .unwrap();

    let file = upload(&app, &user, "contract.pdf", scan()).await;

    assert_eq!(file["note"], "pages_as_pictures:1", "{file}");
    assert!(ask_about(&app, &user, &file).await.contains("sees 1 pictures"));
}

#[laravel::test]
async fn a_deleted_file_comes_back_only_for_its_owner(app: Application) {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    let file = upload(&app, &user, "notes.txt", b"Buy bread".to_vec()).await;
    let address = format!("/files/{}", file["uid"].as_str().unwrap());

    app.delete(&address).acting_as(&user).await.assert_no_content();
    app.get(&address).acting_as(&user).await.assert_not_found();
    app.post(format!("{address}/restore"))
        .acting_as(&stranger)
        .await
        .assert_not_found();
    app.post(format!("{address}/restore"))
        .acting_as(&user)
        .await
        .assert_no_content();
    app.get(&address).acting_as(&user).await.assert_ok();
}

#[laravel::test]
async fn a_model_looks_at_a_picture_by_its_id(app: Application) -> laravel::Result<()> {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let (own, foreign) = (photo(&app, &user).await, photo(&app, &stranger).await);
    let look = async |client_id: &str, file: &str| {
        let wish = format!(r#"please look_at_picture {{"file":"{file}"}}"#);
        let chat: Value = app
            .post("/chats")
            .acting_as(&user)
            .json(json!({ "client_id": client_id, "content": wish }))
            .await
            .assert_ok()
            .json();
        settled(&app, &user, chat["uid"].as_str().unwrap()).await;

        told().await
    };

    assert!(
        !look("client-blind", &own).await.contains("See a picture that was made"),
        "a blind model has no such tool"
    );

    db::query!("UPDATE ai_models SET sees_images = true").update().await?;
    let seen = look("client-seeing", &own).await;
    assert!(
        seen.contains("See a picture that was made") && seen.contains("image_url"),
        "{seen}"
    );
    assert!(!look("client-foreign", &foreign).await.contains("image_url"));

    Ok(())
}

#[laravel::test]
async fn a_picture_with_no_room_to_keep_it_is_not_paid_for(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("painter", "image").await;
    let photo = photo(&app, &user).await;
    db::query!("UPDATE platform SET trial_files_bytes = 1000")
        .update()
        .await?;

    app.post(format!("/photo/{photo}"))
        .acting_as(&user)
        .header("accept", "application/json")
        .form([("change", "background"), ("words", "a forest")])
        .await
        .assert_status(402);
    assert_eq!(
        db::query!("SELECT count(*) FROM usage_calls").scalar::<i64>().await?,
        Some(0)
    );
    Ok(())
}

#[laravel::test]
async fn what_is_paid_for_is_kept_even_without_room(_app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let seat = Seat::of(&user).await?;
    db::query!("UPDATE platform SET trial_files_bytes = 0").update().await?;
    let keep = async |paid: bool| {
        let from = Origin {
            paid,
            ..Origin::default()
        };

        files::store(&user, &seat, "song.mp3", None, b"ID3".to_vec(), from).await
    };

    assert!(keep(false).await.is_err());
    keep(true).await?;
    Ok(())
}
