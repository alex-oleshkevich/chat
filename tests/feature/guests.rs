use crate::support::{PICTURE, add_model, connect_model, person, settled, start_chat, told};
use app::actions::meanings;
use app::models::{Seat, User};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

/// Gives the address of the page for guests.
async fn share(app: &Application, owner: &User, uid: &str, mode: &str, with_files: bool) -> String {
    let shared: Value = app
        .put(format!("/c/{uid}/link"))
        .acting_as(owner)
        .json(json!({ "mode": mode, "with_files": with_files, "days": 30 }))
        .await
        .assert_ok()
        .json();

    format!("/t/{}", shared["link"]["token"].as_str().unwrap())
}

async fn take(app: &Application, user: &User, page: &str, client_id: &str) -> String {
    let taken: Value = app
        .post(page)
        .acting_as(user)
        .json(json!({ "client_id": client_id }))
        .await
        .assert_ok()
        .json();

    taken["uid"].as_str().unwrap().to_owned()
}

async fn upload(app: &Application, user: &User, name: &str, bytes: &[u8]) -> String {
    let file: Value = app
        .post("/files")
        .acting_as(user)
        .attach("file", Attachment::from_data(bytes.to_vec(), name.to_owned()))
        .await
        .assert_ok()
        .json();

    file["uid"].as_str().unwrap().to_owned()
}

/// A chat with something hidden in every place a guest does not see. Gives the chat, the file of the owner and the picture
/// a model made.
async fn chat_with_secrets(app: &Application, owner: &User) -> laravel::Result<(String, String, String)> {
    let note = upload(app, owner, "secret-salary.txt", b"SECRET of the file").await;
    let drawn = upload(app, owner, "Cup.gif", &BASE64_STANDARD.decode(PICTURE).unwrap()).await;
    db::query!("UPDATE files SET origin = 'generated', prompt = 'SECRET words of the picture' WHERE uid = {drawn}")
        .update()
        .await?;
    // It stands only in the page, so a guest sees the picture and never its name.
    let passport = upload(
        app,
        owner,
        "SECRET-passport.gif",
        &BASE64_STANDARD.decode(PICTURE).unwrap(),
    )
    .await;
    let made: Value = app
        .post("/chats")
        .acting_as(owner)
        .json(json!({ "client_id": "client-first", "content": "make a page", "files": [note], "web": false }))
        .await
        .assert_ok()
        .json();
    let uid = made["uid"].as_str().unwrap().to_owned();
    let answer = settled(app, owner, &uid).await[1]["id"].as_i64().unwrap();
    let own = format!("{}/c/other?at=1", laravel::config().app.url.trim_end_matches('/'));
    let page = format!("<h1>Cups</h1><img src=\"file:{drawn}\"><img src=\"file:{passport}\">");
    db::query!("INSERT INTO message_files (message_id, file_id) SELECT {answer}, id FROM files WHERE uid = {drawn}")
        .insert()
        .await?;
    db::query!(
        "UPDATE message_steps SET detail = '{{\"input\":\"SECRET input\",\"output\":\"SECRET output\"}}', title = 'SECRET step'"
    )
    .update()
    .await?;
    db::query!(
        "INSERT INTO message_steps (message_id, call_id, seq, tool, title, status, detail)
         VALUES ({answer}, 'card', 50, 'show_card', 'SECRET title', 'done', '{{\"card\":{{\"card\":\"numbers\",\"title\":\"Sales\"}}}}')"
    )
    .insert()
    .await?;
    db::query!("INSERT INTO summaries (message_id, text, created_at) VALUES ({answer}, 'SECRET summary', 1)")
        .insert()
        .await?;
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at)
         VALUES ({answer}, 1, {own}, 'SECRET chat', 'SECRET words', 1), ({answer}, 2, 'https://example.com/news', 'News', 'SECRET piece', 1)"
    )
    .insert()
    .await?;
    db::query!("UPDATE messages SET prompt = 'SECRET prompt', pointed = '{{\"artifact\":\"x\",\"title\":\"SECRET\",\"name\":\"\"}}' WHERE id < {answer}")
        .update()
        .await?;
    db::query!("UPDATE artifact_versions SET content = {page}, note = 'SECRET note'")
        .update()
        .await?;
    // What the owner changed by hand later, guests do not see.
    db::query!(
        "INSERT INTO artifact_versions (artifact_id, number, content, note, author, created_at)
         SELECT id, 2, 'SECRET edit', '', 'Ann', 2 FROM artifacts"
    )
    .insert()
    .await?;

    Ok((uid, note, drawn))
}

/// Every word in the rows of the chat with this uid.
async fn rows_of(uid: &str) -> laravel::Result<String> {
    let rows: Vec<String> = db::query!(
        "WITH c AS (SELECT * FROM chats WHERE uid = {uid}), m AS (SELECT * FROM messages WHERE chat_id = (SELECT id FROM c))
         SELECT json_build_array(title, model_id, folder_id, connections, forked_from)::text FROM c
         UNION ALL SELECT json_build_array(content, prompt, pointed, form, user_id, copied_from, client_id, model_id)::text FROM m
         UNION ALL SELECT json_build_array(tool, title, detail)::text FROM message_steps WHERE message_id IN (SELECT id FROM m)
         UNION ALL SELECT json_build_array(url, title, text)::text FROM sources WHERE message_id IN (SELECT id FROM m)
         UNION ALL SELECT text FROM summaries WHERE message_id IN (SELECT id FROM m)
         UNION ALL SELECT json_build_array(f.name, f.prompt, f.text, f.model_name)::text FROM files f WHERE f.chat_id = (SELECT id FROM c)
         UNION ALL SELECT json_build_array(v.content, v.note, v.author)::text FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id
           WHERE a.chat_id = (SELECT id FROM c)"
    )
    .select_as()
    .await?;

    Ok(rows.join("\n"))
}

#[laravel::test]
async fn a_copy_of_a_shared_chat_holds_only_what_the_guest_saw(app: Application) -> laravel::Result<()> {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let (uid, note, drawn) = chat_with_secrets(&app, &owner).await?;
    let page = share(&app, &owner, &uid, "live", false).await;
    assert!(!app.get(&page).await.assert_ok().text().contains("SECRET"));

    let copy = take(&app, &guest, &page, "client-taken").await;
    assert_ne!(copy, uid);
    let rows = rows_of(&copy).await?;
    assert!(!rows.contains("SECRET") && !rows.contains("secret"), "{rows}");
    assert!(!rows.contains(&note) && !rows.contains(&drawn), "{rows}");
    assert!(
        rows.contains("make a page")
            && rows.contains("Cups")
            && rows.contains("Sales")
            && rows.contains("example.com/news"),
        "{rows}"
    );

    let shown = app.get(format!("/c/{copy}")).acting_as(&guest).await.assert_ok().text();
    for hidden in ["SECRET", "ann@example.com", uid.as_str(), note.as_str(), drawn.as_str()] {
        assert!(!shown.contains(hidden), "{hidden} is in the page");
    }

    let messages = settled(&app, &guest, &copy).await;
    let (picture, artifact) = (&messages[1]["files"][0]["uid"], &messages[1]["artifacts"][0]);
    assert_eq!(messages[0]["files"], json!([]));
    assert_eq!(artifact["number"], 1);
    let artifact: Value = app
        .get(format!("/artifacts/{}", artifact["uid"].as_str().unwrap()))
        .acting_as(&guest)
        .await
        .assert_ok()
        .json();
    assert!(artifact.to_string().contains(picture.as_str().unwrap()), "{artifact}");

    // Nothing of the owner opens for the guest, and nothing of the guest for the owner.
    for (who, address) in [
        (&guest, format!("/c/{uid}")),
        (&guest, format!("/files/{note}")),
        (&guest, format!("/files/{drawn}")),
        (&owner, format!("/c/{copy}")),
        (&owner, format!("/files/{}", picture.as_str().unwrap())),
    ] {
        app.get(&address).acting_as(who).await.assert_not_found();
    }

    app.put(format!("/c/{uid}/link"))
        .acting_as(&owner)
        .json(json!({ "mode": "closed", "with_files": false, "days": 30 }))
        .await
        .assert_ok();
    app.get(&page).await.assert_not_found();
    app.get(format!("/files/{}", picture.as_str().unwrap()))
        .acting_as(&guest)
        .await
        .assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_guest_needs_room_only_for_the_picture_as_shown_in_the_page(app: Application) -> laravel::Result<()> {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &owner, "make a page").await;
    settled(&app, &owner, &uid).await;
    let mut original = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(4096, 128)
        .write_to(&mut original, image::ImageFormat::Jpeg)
        .unwrap();
    let picture = upload(&app, &owner, "wide.jpg", original.get_ref()).await;
    let content = format!(r#"<img src="file:{picture}">"#);
    db::query!("UPDATE artifact_versions SET content = {content}")
        .update()
        .await?;
    let page = share(&app, &owner, &uid, "copy", false).await;
    let room = i64::try_from(original.get_ref().len() / 2)?;
    db::query!("UPDATE platform SET trial_files_bytes = {room}")
        .update()
        .await?;

    take(&app, &guest, &page, "client-taken").await;
    let bytes = db::query!("SELECT bytes FROM files WHERE user_id = {guest.id}")
        .scalar::<i64>()
        .await?
        .unwrap();
    assert!(bytes > 0 && bytes <= room);

    Ok(())
}

#[laravel::test]
async fn files_come_with_the_copy_when_the_owner_opened_them(app: Application) -> laravel::Result<()> {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let (uid, note, _) = chat_with_secrets(&app, &owner).await?;
    let page = share(&app, &owner, &uid, "copy", true).await;

    let copy = take(&app, &guest, &page, "client-taken").await;
    let messages = settled(&app, &guest, &copy).await;
    let file = &messages[0]["files"][0];
    assert_eq!(file["name"], "secret-salary.txt");
    assert_ne!(file["uid"], note.as_str());
    let taken = db::query!("SELECT count(*) FROM files WHERE user_id = {guest.id} AND bytes > 0")
        .scalar::<i64>()
        .await?;
    assert_eq!(taken, Some(3), "the copies count in the plan of the guest");

    // Neither now nor after a change of the model do these words get into the search by meaning.
    for model in ["meaner", "another-meaner"] {
        db::query!("DELETE FROM ai_models WHERE kind = 'embedding'")
            .delete()
            .await?;
        add_model(model, "embedding").await;
        meanings::understand().await?;
        let known: Vec<(i64, i64)> = db::query!(
            "SELECT count(*), count(*) FILTER (WHERE coalesce(m.taken, f.taken)) FROM meanings s
             LEFT JOIN messages m ON m.id = s.message_id LEFT JOIN files f ON f.id = s.file_id"
        )
        .select_as()
        .await?;
        assert!(known[0].0 > 0 && known[0].1 == 0, "{known:?}");
    }

    Ok(())
}

#[laravel::test]
async fn only_an_open_link_gives_a_copy_and_only_once(app: Application) -> laravel::Result<()> {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    settled(&app, &owner, &uid).await;
    let page = share(&app, &owner, &uid, "copy", false).await;
    let press = json!({ "client_id": "client-taken" });

    app.post(&page).json(press.clone()).await.assert_status(401);
    app.get(format!("{page}/enter")).await.assert_redirect_to("/login");
    app.get(format!("{page}/enter"))
        .acting_as(&guest)
        .await
        .assert_redirect_to(&page);

    // Said after the copy for guests was made.
    app.post(format!("/c/{uid}/messages"))
        .acting_as(&owner)
        .json(json!({ "client_id": "client-later", "content": "Between us" }))
        .await
        .assert_no_content();
    settled(&app, &owner, &uid).await;

    let copy = take(&app, &guest, &page, "client-taken").await;
    assert_eq!(take(&app, &guest, &page, "client-taken").await, copy);
    assert_eq!(settled(&app, &guest, &copy).await.len(), 2);
    assert_eq!(take(&app, &owner, &page, "client-owner").await, uid);

    let closed = async || {
        app.post(&page)
            .acting_as(&guest)
            .json(json!({ "client_id": "client-closed" }))
            .await
            .assert_not_found();
    };
    db::query!("UPDATE users SET blocked_at = CURRENT_TIMESTAMP WHERE id = {owner.id}")
        .update()
        .await?;
    closed().await;
    db::query!("UPDATE users SET blocked_at = NULL").update().await?;
    db::query!("UPDATE chat_links SET expires_at = 1").update().await?;
    closed().await;
    db::query!("UPDATE chat_links SET expires_at = 9000000000000")
        .update()
        .await?;
    db::query!("UPDATE chats SET deleted_at = 1 WHERE uid = {uid}")
        .update()
        .await?;
    closed().await;
    app.post("/t/made-up-token")
        .acting_as(&guest)
        .json(press)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn words_of_another_person_do_not_act_for_the_one_who_took_them(app: Application) -> laravel::Result<()> {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(
        &app,
        &owner,
        "Spell with http://localhost/?letter=a and http://localhost/?letter=b",
    )
    .await;
    settled(&app, &owner, &uid).await;
    let page = share(&app, &owner, &uid, "live", false).await;
    let copy = take(&app, &guest, &page, "client-taken").await;
    let ask = async |uid: String, client_id: &str, words: &str| {
        app.post(format!("/c/{uid}/messages"))
            .acting_as(&guest)
            .json(json!({ "client_id": client_id, "content": words, "web": true }))
            .await
            .assert_no_content();

        settled(&app, &guest, &uid).await.pop().unwrap()["steps"].to_string()
    };
    let refusal = "Only addresses from search results";
    let open = r#"please read_page {"url":"http://localhost/?letter=a"}"#;

    told().await;
    // The question itself names the address, so the stranger's words are tried in another one.
    let steps = ask(copy.clone(), "client-own-word", open).await;
    assert!(steps.contains("read_page") && !steps.contains(refusal), "{steps}");
    assert!(told().await.contains("was copied from another person"));

    let agent = app::actions::tools::Desk {
        user: guest.clone(),
        seat: Seat::of(&guest).await?,
        chat_id: db::query!("SELECT id FROM chats WHERE uid = {copy}")
            .scalar::<i64>()
            .await?
            .unwrap(),
        answer_id: 0,
        web: true,
        errand: None,
        temporary: false,
        rehearsal: false,
        reads_only: false,
        unattended: false,
        aloud: false,
        room: false,
        sessions: Default::default(),
        drawn: Default::default(),
        papers: Default::default(),
    };
    assert!(!agent.may_open("http://localhost/?letter=b").await?);
    // An answer here may repeat these words, and a find of it is no better. A find in another chat of the person is.
    let answer = settled(&app, &guest, &copy).await.pop().unwrap()["id"]
        .as_i64()
        .unwrap();
    let own = start_chat(&app, &guest, "What is new?").await;
    let other = settled(&app, &guest, &own).await[1]["id"].as_i64().unwrap();
    let site = laravel::config().app.url.trim_end_matches('/').to_owned();
    for (number, chat, id, opens) in [(90, &copy, answer, false), (91, &own, other, true)] {
        let url = format!("{site}/c/{chat}?at={id}");
        db::query!(
            "INSERT INTO sources (message_id, number, url, title, text, read_at)
             VALUES ({answer}, {number}, {url}, '', 'It was http://localhost/?letter=b', 1)"
        )
        .insert()
        .await?;
        assert_eq!(agent.may_open("http://localhost/?letter=b").await?, opens);
    }

    // The care goes on in a chat started from the copy.
    let last = settled(&app, &guest, &copy).await.pop().unwrap()["id"].clone();
    let fork: Value = app
        .post(format!("/c/{copy}/messages/{last}/forks"))
        .acting_as(&guest)
        .json(json!({ "client_id": "client-forked" }))
        .await
        .assert_ok()
        .json();
    let fork = fork["uid"].as_str().unwrap().to_owned();
    let careful: Vec<(bool, bool, i64)> = db::query!(
        "SELECT strange, heard_strangers, (SELECT count(*) FROM messages m WHERE m.chat_id = c.id AND m.taken) FROM chats c
         WHERE uid IN ({copy}, {fork})"
    )
    .select_as()
    .await?;
    assert_eq!(careful, [(true, true, 2), (true, true, 2)]);

    Ok(())
}

#[laravel::test]
async fn a_chat_of_several_people_is_taken_without_their_accounts(app: Application) -> laravel::Result<()> {
    let (owner, friend, guest) = (
        person("ann@example.com").await,
        person("carl@example.com").await,
        person("bob@example.com").await,
    );
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    settled(&app, &owner, &uid).await;
    db::query!("UPDATE messages SET user_id = {friend.id} WHERE role = 'user'")
        .update()
        .await?;
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {friend.id}, 'writer', 1 FROM chats"
    )
    .insert()
    .await?;
    let page = share(&app, &owner, &uid, "live", false).await;

    let copy = take(&app, &guest, &page, "client-taken").await;
    let messages = settled(&app, &guest, &copy).await;
    assert_eq!(messages[0]["user_id"], Value::Null);
    assert!(
        messages[0]["content"].as_str().unwrap().ends_with(": What is new?"),
        "{}",
        messages[0]
    );

    Ok(())
}
