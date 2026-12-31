use crate::support::{add_model, connect_model, person, settled, start_chat};
use app::actions::meanings;
use app::models::User;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

async fn look(app: &Application, user: &User, words: &str) -> Vec<Value> {
    let found: Value = app
        .get(format!("/search/meaning?q={words}"))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    found.as_array().unwrap().clone()
}

#[laravel::test]
async fn other_words_find_the_place_only_for_its_owner(app: Application) -> laravel::Result<()> {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &user, "No discount on mugs").await;
    settled(&app, &user, &uid).await;
    let pets = start_chat(&app, &user, "My cat is ill").await;
    settled(&app, &user, &pets).await;
    assert_eq!(look(&app, &user, "cheaper").await, Vec::<Value>::new());

    add_model("meaner", "embedding").await;
    meanings::understand().await?;
    let found = look(&app, &user, "cheaper").await;

    assert_eq!(found.len(), 1);
    assert_eq!(found[0]["chat_uid"], uid.as_str());
    assert_eq!(found[0]["text"], "No discount on mugs");
    assert!(look(&app, &stranger, "cheaper").await.is_empty());
    assert!(look(&app, &user, "qzzvv").await.is_empty());
    let paid =
        db::query!("SELECT count(*) FROM usage_calls WHERE kind = 'embedding' AND funding = 'house' AND cost_nano > 0")
            .scalar::<i64>()
            .await?;
    assert_eq!(paid, Some(1));
    Ok(())
}

#[laravel::test]
async fn files_of_a_folder_belong_to_its_owner(app: Application) -> laravel::Result<()> {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    add_model("meaner", "embedding").await;
    app.post("/folders")
        .acting_as(&user)
        .json(json!({ "name": "Shop" }))
        .await;
    let folder = db::query!("SELECT id FROM folders").scalar::<i64>().await?.unwrap();
    let file: Value = app
        .post("/files")
        .acting_as(&user)
        .attach(
            "file",
            Attachment::from_data(b"The price of a mug is 12".to_vec(), "prices.txt"),
        )
        .await
        .assert_ok()
        .json();
    let address = format!("/folders/{folder}/files/{}", file["uid"].as_str().unwrap());

    app.put(&address).acting_as(&stranger).await.assert_not_found();
    app.put(&address).acting_as(&user).await.assert_status(204);
    meanings::understand().await?;
    let shelf = meanings::Shelf::Folder(folder);

    assert_eq!(
        meanings::find(user.id, &shelf, "cheap", 5).await?[0].1.title,
        "prices.txt"
    );
    assert!(meanings::find(stranger.id, &shelf, "cheap", 5).await?.is_empty());

    // The file came from a chat of another person, and that chat is closed to this one now.
    let owner_id = stranger.id;
    db::query!("UPDATE files SET user_id = {owner_id}").update().await?;
    assert!(meanings::find(user.id, &shelf, "cheap", 5).await?.is_empty());
    app.get(format!("/folders/{folder}/files"))
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_exact_json(json!([]));
    db::query!("UPDATE files SET user_id = {user.id}").update().await?;

    // The file belongs to a team the person is not in any more.
    let own = db::query!("SELECT workspace_id FROM files").scalar::<i64>().await?;
    db::query!("UPDATE files SET workspace_id = (SELECT workspace_id FROM members WHERE user_id = {owner_id})")
        .update()
        .await?;
    assert!(meanings::find(user.id, &shelf, "cheap", 5).await?.is_empty());
    app.get(format!("/folders/{folder}/files"))
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_exact_json(json!([]));
    db::query!("UPDATE files SET workspace_id = {own}").update().await?;

    app.delete(&address).acting_as(&user).await.assert_status(204);
    assert!(meanings::find(user.id, &shelf, "cheap", 5).await?.is_empty());
    Ok(())
}

#[laravel::test]
async fn a_file_of_a_temporary_chat_is_not_found(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("meaner", "embedding").await;
    let file: Value = app
        .post("/files")
        .acting_as(&user)
        .form([("with_question", "true")])
        .attach(
            "file",
            Attachment::from_data(b"No discount on mugs".to_vec(), "prices.txt"),
        )
        .await
        .assert_ok()
        .json();
    // The file is understood before the question is sent, when nobody knows yet whose it will be.
    meanings::understand().await?;
    assert_eq!(look(&app, &user, "cheaper").await.len(), 1);

    let chat: Value = app
        .post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-one", "content": "Read it", "files": [file["uid"]], "temporary": true }))
        .await
        .assert_ok()
        .json();
    settled(&app, &user, chat["uid"].as_str().unwrap()).await;

    assert!(look(&app, &user, "cheaper").await.is_empty());
    Ok(())
}

#[laravel::test]
async fn a_number_is_found_in_a_file_of_the_folder_by_its_very_words(app: Application) -> laravel::Result<()> {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    add_model("meaner", "embedding").await;
    app.post("/folders")
        .acting_as(&user)
        .json(json!({ "name": "Shop" }))
        .await;
    let folder = db::query!("SELECT id FROM folders").scalar::<i64>().await?.unwrap();
    // The model hears only about cats, so the meaning leads nowhere.
    let filler = "The cat sleeps on the sofa all day. ".repeat(60);
    let text = format!("{filler}\n\nThe cat has the bill INV-2041.\n\n{filler}");
    for name in ["bills.txt", "elsewhere.txt"] {
        let file: Value = app
            .post("/files")
            .acting_as(&user)
            .attach("file", Attachment::from_data(text.clone().into_bytes(), name))
            .await
            .assert_ok()
            .json();
        if name == "bills.txt" {
            app.put(format!("/folders/{folder}/files/{}", file["uid"].as_str().unwrap()))
                .acting_as(&user)
                .await
                .assert_no_content();
        }
    }
    meanings::understand().await?;
    let shelf = meanings::Shelf::Folder(folder);

    let finds = meanings::find(user.id, &shelf, "What is INV-2041 for?", 5).await?;
    assert_eq!(finds.len(), 1);
    assert_eq!(finds[0].1.title, "bills.txt");
    assert!(finds[0].1.text.contains("INV-2041"));
    assert!(
        meanings::find(user.id, &shelf, "What is INV-2042 for?", 5)
            .await?
            .is_empty()
    );
    assert!(meanings::find(stranger.id, &shelf, "INV-2041", 5).await?.is_empty());

    Ok(())
}
