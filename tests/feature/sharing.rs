use crate::support::{connect_model, person, settled, start_chat};
use app::actions::tools::Desk;
use app::actions::{chats, connections};
use app::models::{Seat, User};
use laravel::ai::ToolDefinition;
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

async fn share(app: &Application, owner: &User, uid: &str, mode: &str) -> Value {
    app.put(format!("/c/{uid}/link"))
        .acting_as(owner)
        .json(json!({ "mode": mode, "with_files": false, "days": 30 }))
        .await
        .json()
}

#[laravel::test]
async fn a_guest_link_shows_the_chat_until_it_is_closed(app: Application) {
    let owner = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    settled(&app, &owner, &uid).await;

    let shared = share(&app, &owner, &uid, "live").await;
    let address = format!("/t/{}", shared["link"]["token"].as_str().unwrap());
    let page = app.get(&address).await;
    page.assert_ok();
    assert!(page.text().contains("Hello world after 1 turns"));
    assert!(!page.text().contains("ann@example.com"));

    db::query!("UPDATE users SET blocked_at = CURRENT_TIMESTAMP")
        .update()
        .await
        .unwrap();
    app.get(&address).await.assert_not_found();
    db::query!("UPDATE users SET blocked_at = NULL").update().await.unwrap();

    share(&app, &owner, &uid, "closed").await;
    app.get(&address).await.assert_not_found();
}

#[laravel::test]
async fn a_restored_chat_does_not_open_its_old_link(app: Application) {
    let owner = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    settled(&app, &owner, &uid).await;
    let shared = share(&app, &owner, &uid, "live").await;
    let address = format!("/t/{}", shared["link"]["token"].as_str().unwrap());
    app.get(&address).await.assert_ok();

    app.delete(format!("/c/{uid}"))
        .acting_as(&owner)
        .await
        .assert_status(204);
    app.post(format!("/c/{uid}/restore"))
        .acting_as(&owner)
        .await
        .assert_status(204);

    app.get(&address).await.assert_not_found();
}

#[laravel::test]
async fn links_of_a_person_who_left_open_nothing(app: Application) {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &owner, "make a page").await;
    settled(&app, &owner, &uid).await;
    let base = format!("/c/{uid}");
    let invitation = invite(&app, &owner, &base).await;
    let shared = share(&app, &owner, &uid, "live").await;
    let artifact = db::query!("SELECT uid FROM artifacts")
        .scalar::<String>()
        .await
        .unwrap()
        .unwrap();
    let changed: Value = app
        .patch(format!("/artifacts/{artifact}"))
        .acting_as(&owner)
        .json(json!({ "access": "link" }))
        .await
        .assert_ok()
        .json();
    let chat = format!("/t/{}", shared["link"]["token"].as_str().unwrap());
    let links = [
        format!("{chat}/artifacts/{artifact}"),
        chat,
        format!("/s/{}", changed["artifact"]["token"].as_str().unwrap()),
    ];
    for link in &links {
        app.get(link).await.assert_ok();
    }

    let owner_id = owner.id;
    db::query!("UPDATE members SET disabled_at = 1 WHERE user_id = {owner_id}")
        .update()
        .await
        .unwrap();

    for link in &links {
        app.get(link).await.assert_not_found();
    }
    app.post(&invitation).acting_as(&guest).await.assert_not_found();
}

async fn invite(app: &Application, owner: &User, base: &str) -> String {
    let shared = app
        .post(format!("{base}/people"))
        .acting_as(owner)
        .json(json!({ "email": "bob@example.com", "role": "writer" }))
        .await
        .json();
    let link = shared["invites"][0]["link"].as_str().unwrap();

    link[link.find("/chat-invite").unwrap()..].to_owned()
}

#[laravel::test]
async fn an_invited_person_writes_and_a_removed_one_sees_nothing(app: Application) {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    settled(&app, &owner, &uid).await;
    let base = format!("/c/{uid}");
    app.get(&base).acting_as(&guest).await.assert_not_found();

    let closed = invite(&app, &owner, &base).await;
    let invitation = &invite(&app, &owner, &base).await;
    app.post(&closed).acting_as(&guest).await.assert_not_found();
    app.post(invitation).acting_as(&guest).await.assert_redirect_to(&base);
    app.post(invitation).acting_as(&guest).await.assert_not_found();

    app.post(format!("{base}/messages"))
        .acting_as(&guest)
        .json(json!({ "client_id": "client-guest", "content": "Only for people", "calls_ai": false }))
        .await
        .assert_no_content();
    let messages = settled(&app, &owner, &uid).await;
    assert_eq!(messages.len(), 3);
    assert_eq!(messages[2]["content"], "Only for people");
    app.patch(&base)
        .acting_as(&guest)
        .json(json!({ "title": "Mine now" }))
        .await
        .assert_forbidden();

    app.delete(format!("{base}/people/{}", guest.id))
        .acting_as(&owner)
        .await
        .assert_ok();
    app.get(&base).acting_as(&guest).await.assert_not_found();
    let seat = Seat::of(&guest).await.unwrap();
    assert!(chats::find(&guest, &seat, &uid).await.is_err());
}

#[laravel::test]
async fn finds_in_other_chats_stay_with_the_owner(app: Application) {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    let answer = settled(&app, &owner, &uid).await[1]["id"].as_i64().unwrap();
    let own = format!("{}/c/other?at=1", laravel::config().app.url.trim_end_matches('/'));
    for (number, url) in [(1, own.as_str()), (2, "https://example.com/news")] {
        db::query!(
            "INSERT INTO sources (message_id, number, url, title, text, read_at) VALUES ({answer}, {number}, {url}, 'Page', 'Words', 1)"
        )
        .insert()
        .await
        .unwrap();
    }
    let base = format!("/c/{uid}");
    let invitation = invite(&app, &owner, &base).await;
    app.post(&invitation).acting_as(&guest).await.assert_redirect_to(&base);

    for (who, known) in [(&owner, vec![1, 2]), (&guest, vec![2])] {
        let messages = settled(&app, who, &uid).await;
        let numbers: Vec<i64> = messages[1]["sources"]
            .as_array()
            .unwrap()
            .iter()
            .map(|source| source["number"].as_i64().unwrap())
            .collect();
        assert_eq!(numbers, known);
    }

    let compared = db::query!(
        "INSERT INTO comparisons (question_id, picked_id, created_at) SELECT parent_id, id, 1 FROM messages WHERE id = {answer} RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap()
    .unwrap();
    db::query!("UPDATE messages SET comparison_id = {compared} WHERE id = {answer}")
        .update()
        .await
        .unwrap();
    let other = db::query!(
        "INSERT INTO messages (chat_id, parent_id, role, content, status, created_at, comparison_id, place)
         SELECT chat_id, parent_id, role, 'Another answer', 'done', 1, {compared}, 1 FROM messages WHERE id = {answer} RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap()
    .unwrap();
    db::query!(
        "INSERT INTO sources (message_id, number, url, title, text, read_at) VALUES ({other}, 1, {own}, 'Page', 'Words', 1)"
    )
    .insert()
    .await
    .unwrap();
    for (who, known) in [(&owner, 1), (&guest, 0)] {
        let page: Value = app
            .get(format!("{base}/messages"))
            .acting_as(who)
            .await
            .assert_ok()
            .json();
        assert_eq!(page["beside"][0]["sources"].as_array().unwrap().len(), known, "{page}");
    }

    let source = format!("{base}/messages/{answer}/sources/1");
    app.get(&source).acting_as(&owner).await.assert_ok();
    app.get(&source).acting_as(&guest).await.assert_not_found();
}

#[laravel::test]
async fn a_service_added_by_address_shows_the_icon_of_its_site(app: Application) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let site = format!("http://{}/mcp", listener.local_addr().unwrap());
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut request = [0; 1024];
            let read = socket.read(&mut request).await.unwrap();
            let body = if request[..read].starts_with(b"GET /brand.svg ") {
                "<svg xmlns='http://www.w3.org/2000/svg'/>"
            } else {
                "<html><head><link rel='icon' href='/brand.svg'></head></html>"
            };
            let length = body.len();
            let answer = format!("HTTP/1.1 200 OK\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{body}");
            socket.write_all(answer.as_bytes()).await.unwrap();
        }
    });
    let (owner, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    let (owner_id, workspace_id) = (owner.id, Seat::of(&owner).await.unwrap().workspace_id);
    for (uid, url) in [("own", site.as_str()), ("known", "https://mcp.notion.com/mcp")] {
        db::query!(
            "INSERT INTO connections (uid, workspace_id, user_id, name, url, icon, auth, status, created_at)
             VALUES ({uid}, {workspace_id}, {owner_id}, {uid}, {url}, '', 'none', 'ok', 0)"
        )
        .insert()
        .await
        .unwrap();
    }

    let list: Value = app.get("/connections/list").acting_as(&owner).await.assert_ok().json();
    let logos: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["logo"].as_str().unwrap())
        .collect();
    assert_eq!(logos, ["/connections/own/logo", "/services/mcp.notion.com.png"]);

    app.get(logos[0])
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("content-type", "image/svg+xml")
        .assert_header(
            "content-security-policy",
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        );
    app.get(logos[0]).acting_as(&stranger).await.assert_not_found();
}

fn desk(user: &User, seat: &Seat, room: bool) -> Desk {
    Desk {
        errand: None,
        temporary: false,
        user: user.clone(),
        seat: seat.clone(),
        chat_id: 0,
        answer_id: 0,
        web: false,
        rehearsal: false,
        reads_only: false,
        drawn: Default::default(),
        papers: Default::default(),
        unattended: false,
        aloud: false,
        room,
        sessions: Default::default(),
    }
}

#[laravel::test]
async fn accounts_of_one_service_have_their_own_tools(_app: Application) {
    let owner = person("ann@example.com").await;
    let seat = Seat::of(&owner).await.unwrap();
    let (owner_id, workspace_id) = (owner.id, seat.workspace_id);
    let names = ["Notion", "Notion 2", "Рабочий", "Личный"];
    for (order, name) in (0_i64..).zip(names) {
        let id = db::query!(
            "INSERT INTO connections (uid, workspace_id, user_id, name, url, icon, auth, status, created_at)
             VALUES ({name}, {workspace_id}, {owner_id}, {name}, 'https://mcp.notion.com/mcp', 'notes', 'oauth', 'ok', {order})
             RETURNING id"
        )
        .insert_returning_id()
        .await
        .unwrap()
        .unwrap();
        db::query!(
            "INSERT INTO connection_tools (connection_id, name, title, about, input_schema, reads_only, destroys, permission)
             VALUES ({id}, 'search', 'Search', 'Finds pages', '{{}}', true, false, 'auto')"
        )
        .insert()
        .await
        .unwrap();
    }

    let (tools, labels) = connections::tools(&desk(&owner, &seat, false)).await.unwrap();
    assert_eq!(labels.len(), names.len());
    for (tool, name) in tools.iter().zip(names) {
        let ToolDefinition::Function { description, .. } = tool.definition() else {
            panic!("{name}");
        };
        assert_eq!(description, format!("[{name}] Finds pages"));
        assert_eq!(labels[tool.name()], format!("service/{name}/Search"));
    }
}

#[laravel::test]
async fn a_guest_has_no_services_of_the_owner(_app: Application) {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    let seat = Seat::of(&owner).await.unwrap();
    let (owner_id, workspace_id) = (owner.id, seat.workspace_id);
    db::query!(
        "INSERT INTO connections (uid, workspace_id, user_id, name, url, icon, auth, status, created_at)
         VALUES ('mail', {workspace_id}, {owner_id}, 'Mail', 'https://example.com', 'mail', 'none', 'ok', 0)"
    )
    .insert()
    .await
    .unwrap();
    let at_hand =
        async |user: &User, seat: &Seat, room: bool| connections::at_hand(&desk(user, seat, room)).await.unwrap().len();

    assert_eq!(at_hand(&owner, &seat, false).await, 1);
    assert_eq!(at_hand(&owner, &seat, true).await, 0);

    db::query!("UPDATE connections SET in_rooms = true")
        .update()
        .await
        .unwrap();
    assert_eq!(at_hand(&owner, &seat, true).await, 1);
    assert_eq!(at_hand(&guest, &seat, true).await, 0);
}

#[laravel::test]
async fn the_owner_does_not_use_up_their_own_invitation(app: Application) {
    let (owner, guest) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &owner, "What is new?").await;
    settled(&app, &owner, &uid).await;
    let base = format!("/c/{uid}");
    let link = invite(&app, &owner, &base).await;

    app.post(&link).acting_as(&owner).await.assert_redirect_to(&base);
    // Nor with another workspace open, where the chat is not to be found.
    let mut elsewhere = owner.clone();
    let other: i64 = db::query!("INSERT INTO workspaces (name, created_at) VALUES ('Other', 0) RETURNING id")
        .insert_returning_id()
        .await
        .unwrap()
        .unwrap();
    db::query!(
        "INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ({other}, {owner.id}, 'owner', 0)"
    )
    .insert()
    .await
    .unwrap();
    elsewhere.workspace_id = Some(other);
    db::query!("UPDATE users SET workspace_id = {other} WHERE id = {owner.id}")
        .update()
        .await
        .unwrap();
    app.post(&link).acting_as(&elsewhere).await.assert_redirect_to(&base);
    db::query!("UPDATE users SET workspace_id = NULL WHERE id = {owner.id}")
        .update()
        .await
        .unwrap();
    app.post(&link).acting_as(&guest).await.assert_redirect_to(&base);
    app.get(&base).acting_as(&guest).await.assert_ok();
}

#[laravel::test]
async fn a_service_that_fails_once_stays_at_hand(_app: Application) {
    let owner = person("ann@example.com").await;
    let seat = Seat::of(&owner).await.unwrap();
    let (owner_id, workspace_id) = (owner.id, seat.workspace_id);
    db::query!(
        "INSERT INTO connections (uid, workspace_id, user_id, name, url, icon, auth, status, created_at)
         VALUES ('notes', {workspace_id}, {owner_id}, 'Notes', 'http://127.0.0.1:1/mcp', '', 'none', 'ok', 0)"
    )
    .insert()
    .await
    .unwrap();
    let connection = connections::find(&owner, &seat, "notes").await.unwrap();

    assert!(connections::enter(&connection).await.is_err());

    let at_hand = connections::at_hand(&desk(&owner, &seat, false)).await.unwrap();
    assert_eq!(at_hand.len(), 1);
}
