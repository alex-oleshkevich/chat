use app::models::User;
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::db;
use laravel::http::client;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{person, settled};

async fn arrive(app: &Application) -> TestResponse {
    let body = json!({ "type": "email.received", "data": { "email_id": "mail-1" } }).to_string();
    let sent_at = laravel::now().timestamp().as_second().to_string();
    let key = aws_lc_rs::hmac::Key::new(aws_lc_rs::hmac::HMAC_SHA256, b"letters");
    let signature = aws_lc_rs::hmac::sign(&key, format!("msg_1.{sent_at}.{body}").as_bytes());

    app.post("/webhooks/mail")
        .header("content-type", "application/json")
        .header("svix-id", "msg_1")
        .header("svix-timestamp", sent_at)
        .header("svix-signature", format!("v1,{}", BASE64_STANDARD.encode(signature)))
        .body(body)
        .await
}

fn letter(from: &str, dmarc: &str) -> client::HttpFake {
    post(client::fake(), from, dmarc)
}

fn post(service: client::HttpFake, from: &str, dmarc: &str) -> client::HttpFake {
    service
        .with(
            "https://api.resend.com/emails/receiving/mail-1/attachments",
            json!({ "data": [{ "filename": "bill.txt", "content_type": "text/plain", "size": 9, "download_url": "https://files.test/bill" }] }),
        )
        .with(
            "https://api.resend.com/emails/receiving/mail-1",
            json!({
                "from": from, "to": ["abc123@in.test"], "subject": "Fwd: the bill", "text": "Please pay 40 euro.",
                "authentication": { "spf": "pass", "dkim": "pass", "dmarc": dmarc },
            }),
        )
        .with("https://files.test/bill", "Total: 40")
}

async fn chats(app: &Application, user: &User) -> Vec<Value> {
    let found = app.get("/search?q=bill").acting_as(user).await.assert_ok().json();

    serde_json::from_value(found).unwrap()
}

#[laravel::test]
async fn a_forwarded_letter_becomes_a_chat_once(app: Application) {
    let user = person("ann@example.com").await;
    let user_id = user.id;
    db::query!("UPDATE users SET mail_key = 'abc123' WHERE id = {user_id}")
        .update()
        .await
        .unwrap();
    let _mail = letter("Ann <ann@example.com>", "pass");

    arrive(&app).await.assert_no_content();
    arrive(&app).await.assert_no_content();

    let found = chats(&app, &user).await;
    let messages = settled(&app, &user, found[0]["uid"].as_str().unwrap()).await;
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0]["content"], "Fwd: the bill");
    assert_eq!(messages[0]["files"][0]["name"], "letter.txt");
    assert_eq!(messages[0]["files"][1]["name"], "bill.txt");
    let made = db::query!("SELECT count(*) FROM chats WHERE user_id = {user_id}")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(made, Some(1));
}

#[laravel::test]
async fn letters_of_strangers_and_fakes_are_dropped(app: Application) {
    let user = person("ann@example.com").await;
    let user_id = user.id;
    db::query!("UPDATE users SET mail_key = 'abc123' WHERE id = {user_id}")
        .update()
        .await
        .unwrap();

    for (from, dmarc) in [("eve@example.com", "pass"), ("ann@example.com", "gray")] {
        let _mail = letter(from, dmarc);
        arrive(&app).await.assert_no_content();
    }

    assert!(chats(&app, &user).await.is_empty());
}

#[laravel::test]
async fn a_letter_that_broke_on_the_way_leaves_no_files(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let user_id = user.id;
    db::query!("UPDATE users SET mail_key = 'abc123' WHERE id = {user_id}")
        .update()
        .await?;
    let _mail = post(
        client::fake().with("https://files.test/bill", 500),
        "ann@example.com",
        "pass",
    );

    arrive(&app).await.assert_status(500);

    let left = db::query!("SELECT (SELECT count(*) FROM files) + (SELECT count(*) FROM chats)")
        .scalar::<i64>()
        .await?;
    assert_eq!(left, Some(0));
    Ok(())
}

#[laravel::test]
async fn an_address_is_given_changed_and_taken_away(app: Application) {
    let user = person("ann@example.com").await;
    let address = async || {
        let page = app.get("/inbox").acting_as(&user).await.assert_ok().text();

        page.split(|sign: char| !sign.is_ascii_alphanumeric() && !"@.".contains(sign))
            .find(|word| word.ends_with("@in.test"))
            .map(str::to_owned)
    };
    assert_eq!(address().await, None);

    app.put("/inbox/address").acting_as(&user).await.assert_no_content();
    let first = address().await;
    assert!(first.is_some());
    app.put("/inbox/address").acting_as(&user).await.assert_no_content();
    let second = address().await;
    assert!(second.is_some() && second != first);

    app.delete("/inbox/address").acting_as(&user).await.assert_no_content();
    assert_eq!(address().await, None);
}
