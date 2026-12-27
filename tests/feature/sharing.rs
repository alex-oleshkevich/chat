use crate::support::{connect_model, person, settled, start_chat};
use app::actions::tools::Desk;
use app::actions::{chats, connections};
use app::models::{Seat, User};
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;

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
    let at_hand = async |user: &User, seat: &Seat, room: bool| {
        let desk = Desk {
            user: user.clone(),
            seat: seat.clone(),
            chat_id: 0,
            answer_id: 0,
            web: false,
            rehearsal: false,
            drawn: Default::default(),
            unattended: false,
            aloud: false,
            room,
            sessions: Default::default(),
        };

        connections::at_hand(&desk).await.unwrap().len()
    };

    assert_eq!(at_hand(&owner, &seat, false).await, 1);
    assert_eq!(at_hand(&owner, &seat, true).await, 0);

    db::query!("UPDATE connections SET in_rooms = 1")
        .update()
        .await
        .unwrap();
    assert_eq!(at_hand(&owner, &seat, true).await, 1);
    assert_eq!(at_hand(&guest, &seat, true).await, 0);
}
