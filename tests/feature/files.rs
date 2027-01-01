use app::actions::exports;
use app::actions::files;
use app::models::User;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{connect_model, person, settled, start_chat};

/// One sheet of 5 KB with two cells so far apart that it unpacks into hundreds of megabytes.
const FAR_CELLS: &[u8] = include_bytes!("support/far-cells.xls");

async fn upload(app: &Application, user: &User, name: &str, bytes: Vec<u8>) -> Value {
    app.post("/files")
        .acting_as(user)
        .attach("file", Attachment::from_data(bytes, name))
        .await
        .assert_ok()
        .json()
}

async fn text_of(file: &Value) -> Option<String> {
    let uid = file["uid"].as_str().unwrap();

    db::query!("SELECT text FROM files WHERE uid = {uid}")
        .scalar::<Option<String>>()
        .await
        .unwrap()
        .flatten()
}

#[laravel::test]
async fn office_files_are_read(app: Application) {
    let user = person("ann@example.com").await;
    let words = "# Kiln\n\nA very hot oven.";
    let table = r#"{"sheets":[{"name":"Stock","rows":[["Mugs",64]]}]}"#;

    for (name, bytes, wanted) in [
        ("kiln.pdf", exports::draw_pdf(words).unwrap(), "A very hot oven."),
        ("kiln.docx", exports::write_docx(words).unwrap(), "A very hot oven."),
        (
            "stock.xlsx",
            exports::write_xlsx(table, &exports::Counted::new()).unwrap(),
            "[sheet Stock]\n1\tMugs\t64",
        ),
        ("stock.csv", b"Mugs,64".to_vec(), "[sheet stock.csv]\n1\tMugs,64"),
    ] {
        let file = upload(&app, &user, name, bytes).await;
        let text = text_of(&file).await.unwrap_or_default();

        assert!(text.contains(wanted), "{name}: {text}");
        assert_eq!(file["note"], Value::Null, "{name}");
    }
}

#[laravel::test]
#[cfg_attr(not(target_os = "linux"), ignore = "Only Linux limits the memory of a job")]
async fn a_file_that_takes_all_the_memory_harms_nobody(app: Application) {
    let user = person("ann@example.com").await;

    let file = upload(&app, &user, "far.xls", FAR_CELLS.to_vec()).await;

    assert_eq!((&file["kind"], &file["note"]), (&json!("sheet"), &json!("no_text")));
    assert_eq!(text_of(&file).await, None);
    let uid = file["uid"].as_str().unwrap();
    let kept = files::bytes(&files::find(&user, uid).await.unwrap()).await.unwrap();
    assert_eq!(kept, FAR_CELLS);
}

#[laravel::test]
async fn an_answer_is_saved_as_a_file(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "hello").await;
    let answer = settled(&app, &user, &uid).await[1]["id"].clone();

    for (format, start) in [("pdf", "%PDF"), ("docx", "PK")] {
        let saved = app
            .get(format!("/c/{uid}/messages/{answer}/download?format={format}"))
            .acting_as(&user)
            .await;

        saved.assert_ok();
        assert!(saved.text().starts_with(start), "{format}");
    }
}

#[laravel::test]
async fn a_deleted_file_keeps_its_room(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    db::query!("UPDATE platform SET trial_files_bytes = 5").update().await?;
    let file = upload(&app, &user, "cups.txt", b"cups".to_vec()).await;
    let address = format!("/files/{}", file["uid"].as_str().unwrap());
    app.delete(&address).acting_as(&user).await.assert_no_content();

    app.post("/files")
        .acting_as(&user)
        .attach("file", Attachment::from_data(b"mugs".to_vec(), "mugs.txt"))
        .await
        .assert_status(402);
    db::query!("UPDATE platform SET trial_files_bytes = 3").update().await?;
    let restore = async || app.post(format!("{address}/restore")).acting_as(&user).await;
    restore().await.assert_status(402);
    db::query!("UPDATE platform SET trial_files_bytes = 4").update().await?;
    restore().await.assert_no_content();
    Ok(())
}
