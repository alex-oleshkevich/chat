use crate::support::{add_model, connect_model, free_model, person, settled, start_chat};
use app::actions::identity::Profile;
use app::actions::push::{self, Message};
use app::actions::{accounts, comparisons, phones, plans};
use app::models::User;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use laravel::db;
use laravel::http::client::{self, HttpFake};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

const MODULUS: &str = "0D_K8maCT42Lcma0P_fXJlErE33AYJVQ3H47gMvDVmkys8osXm4f_n3PRcpzJLLKOb3IJZhEVyhPM5dymOpujlIPIYZ8tt5QfzdvacKaGJ6DTVI2VagpvTTWYFUdvRq2YmhRj8w65ryKhwZ8GdQkdftYkQARdDhgiO2R8u-90nlQKN0JjQE2bztPCpysOSYKTw7AzRbPH9HGXDdi6WYb1JtNz6m8NWgQpdazLV2s5qgr08g0mwxp9nIFJYqSpPIGPFg3X9blM7lFv_tFzwSXugoWbDyWbl1k-ZIzmIlKF3oxw8L6LNJxng-NLDlozxdJQGWjj0lhr0IM3v9AG9bTrQ";

fn token(changes: &Value) -> String {
    let now = laravel::now().timestamp().as_second();
    let mut claims = json!({
        "sub": "user_1", "sid": "sess_1", "iss": "https://clerk.test", "azp": laravel::config().app.url,
        "iat": now, "nbf": now - 5, "exp": now + 60,
    });
    for (name, value) in changes.as_object().unwrap() {
        claims[name] = value.clone();
    }
    let header = Header {
        kid: Some("key_1".to_owned()),
        ..Header::new(Algorithm::RS256)
    };

    encode(
        &header,
        &claims,
        &EncodingKey::from_rsa_der(include_bytes!("keys/clerk.der")),
    )
    .unwrap()
}

fn clerk_keys() -> HttpFake {
    client::fake().with(
        "https://clerk.test/.well-known/jwks.json",
        json!({ "keys": [{ "kty": "RSA", "use": "sig", "alg": "RS256", "kid": "key_1", "n": MODULUS, "e": "AQAB" }] }),
    )
}

fn clerk(email: &str, status: &str) -> HttpFake {
    clerk_keys().with(
        "https://api.clerk.com/v1/users/*",
        json!({
            "id": "user_1", "first_name": "Ann", "last_name": "Lee", "primary_email_address_id": "mail_1",
            "email_addresses": [{ "id": "mail_1", "email_address": email, "verification": { "status": status } }],
        }),
    )
}

async fn enter(app: &Application, token: String) -> TestResponse {
    app.post("/login").form([("token", token)]).await
}

#[laravel::test]
async fn the_first_sign_in_makes_an_account_and_the_next_one_finds_it(app: Application) -> laravel::Result<()> {
    let _clerk = clerk("Ann@Example.com", "verified");

    enter(&app, token(&json!({}))).await.assert_redirect_to("/");
    enter(&app, token(&json!({}))).await.assert_redirect_to("/");

    let people = User::all().await?;
    assert_eq!(people.len(), 1);
    assert_eq!(
        (people[0].email.as_str(), people[0].name.as_str()),
        ("ann@example.com", "Ann Lee")
    );
    let user_id = people[0].id;
    let owned = db::query!("SELECT count(*) FROM members WHERE user_id = {user_id} AND role = 'owner'")
        .scalar::<i64>()
        .await?;
    assert_eq!(owned, Some(1));
    Ok(())
}

#[laravel::test]
async fn two_first_requests_at_once_make_one_account(_app: Application) -> laravel::Result<()> {
    let ann = Profile {
        clerk_id: "user_1".to_owned(),
        email: "ann@example.com".to_owned(),
        name: "Ann".to_owned(),
    };

    let (first, second) = tokio::join!(accounts::of(&ann), accounts::of(&ann));

    assert_eq!(first?.unwrap().id, second?.unwrap().id);
    assert_eq!(User::all().await?.len(), 1);
    Ok(())
}

#[laravel::test]
async fn an_account_from_before_is_found_by_its_confirmed_email(app: Application) -> laravel::Result<()> {
    let mut old = person("ann@example.com").await;
    laravel::model::update!(old { clerk_id: None }).await?;

    let _clerk = clerk("ann@example.com", "unverified");
    enter(&app, token(&json!({}))).await.assert_redirect_to("/login");
    assert_eq!(User::find_or_fail(old.id).await?.clerk_id, None);

    let _clerk = clerk("ann@example.com", "verified");
    enter(&app, token(&json!({}))).await.assert_redirect_to("/");
    assert_eq!(User::find_or_fail(old.id).await?.clerk_id.as_deref(), Some("user_1"));
    assert_eq!(User::all().await?.len(), 1);
    Ok(())
}

#[laravel::test]
async fn an_email_taken_by_another_person_is_not_handed_over(app: Application) -> laravel::Result<()> {
    let ann = person("ann@example.com").await;
    let _clerk = clerk("ann@example.com", "verified");

    enter(&app, token(&json!({}))).await.assert_status(409);

    assert_eq!(User::find_or_fail(ann.id).await?.clerk_id, ann.clerk_id);
    app.get("/settings").await.assert_redirect_to("/login");
    Ok(())
}

#[laravel::test]
async fn a_token_not_made_for_this_site_does_not_open_it(app: Application) -> laravel::Result<()> {
    let _clerk = clerk("ann@example.com", "verified");
    let long_ago = laravel::now().timestamp().as_second() - 600;

    for changes in [
        json!({ "azp": "https://evil.example" }),
        json!({ "azp": null }),
        json!({ "iss": "https://other.clerk.test" }),
        json!({ "exp": long_ago }),
        json!({ "sts": "pending" }),
    ] {
        enter(&app, token(&changes)).await.assert_redirect_to("/login");
    }
    let mut forged = token(&json!({}));
    forged.truncate(forged.len() - 8);
    enter(&app, forged + "AAAAAAAA").await.assert_redirect_to("/login");

    assert_eq!(User::all().await?.len(), 0);
    Ok(())
}

#[laravel::test]
async fn nobody_new_comes_in_while_signing_up_is_closed(app: Application) -> laravel::Result<()> {
    let clerk = clerk("ann@example.com", "verified");
    db::query!("UPDATE platform SET signup_open = false").update().await?;

    enter(&app, token(&json!({}))).await.assert_redirect_to("/login");

    assert_eq!(User::all().await?.len(), 0);
    clerk.assert_sent(|request| request.url().ends_with("/sessions/sess_1/revoke"));
    Ok(())
}

async fn tell(app: &Application, event: &Value, secret: &[u8]) -> TestResponse {
    let body = event.to_string();
    let sent_at = laravel::now().timestamp().as_second().to_string();
    let key = aws_lc_rs::hmac::Key::new(aws_lc_rs::hmac::HMAC_SHA256, secret);
    let signature = aws_lc_rs::hmac::sign(&key, format!("msg_1.{sent_at}.{body}").as_bytes());

    app.post("/webhooks/clerk")
        .header("content-type", "application/json")
        .header("svix-id", "msg_1")
        .header("svix-timestamp", sent_at)
        .header("svix-signature", format!("v1,{}", STANDARD.encode(signature)))
        .body(body)
        .await
}

#[laravel::test]
async fn an_account_deleted_in_clerk_is_let_go(app: Application) -> laravel::Result<()> {
    let ann = person("ann@example.com").await;
    let event = json!({ "type": "user.deleted", "data": { "id": ann.clerk_id, "deleted": true } });

    tell(&app, &event, b"guess").await.assert_unauthorized();
    assert!(User::find_or_fail(ann.id).await?.clerk_id.is_some());

    connect_model().await;
    let uid = start_chat(&app, &ann, "hello").await;
    let user_id = ann.id;
    db::query!("INSERT INTO memories (user_id, workspace_id, text, updated_at) SELECT id, workspace_id, 'Likes tea', 0 FROM users WHERE id = {user_id}")
        .insert()
        .await?;

    tell(&app, &event, b"secret").await.assert_no_content();
    assert!(User::find_or_fail(ann.id).await?.clerk_id.is_none());
    let left = db::query!(
        "SELECT (SELECT count(*) FROM chats WHERE user_id = {user_id} AND deleted_at IS NULL)
              + (SELECT count(*) FROM memories WHERE user_id = {user_id})"
    )
    .scalar::<i64>()
    .await?;
    assert_eq!(left, Some(0), "{uid}");
    assert_ne!(
        person("ann@example.com").await.id,
        user_id,
        "the address opens a new account"
    );
    Ok(())
}

#[laravel::test]
async fn the_rules_name_who_runs_the_service(app: Application) {
    for page in ["privacy", "terms", "refunds"] {
        let text = app.get(format!("/legal/{page}")).await.assert_ok().text();
        assert!(text.contains("Cups Ltd") && text.contains("help@cups.test"), "{page}");
        assert!(!text.contains(":company"), "{page}");
    }
    app.get("/legal/other").await.assert_not_found();
}

#[laravel::test]
async fn a_live_token_of_a_deleted_person_opens_nothing(app: Application) {
    let _clerk = clerk_keys().with("https://api.clerk.com/v1/users/*", 404);

    app.get("/api/v1/me")
        .header("authorization", format!("Bearer {}", token(&json!({ "azp": null }))))
        .await
        .assert_unauthorized();
}

#[laravel::test]
async fn an_app_opens_a_page_of_the_site_signed_in(app: Application) {
    let clerk = clerk("ann@example.com", "verified");
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));
    let of_site = format!("Bearer {}", token(&json!({})));

    app.get("/enter?to=/settings").await.assert_unauthorized();
    app.get("/enter?to=/settings")
        .header("authorization", &of_site)
        .await
        .assert_unauthorized();

    for elsewhere in ["https://evil.test/", "//evil.test", "/%5Cevil.test", "/%09/evil.test"] {
        app.get(format!("/enter?to={elsewhere}"))
            .header("authorization", &of_app)
            .await
            .assert_redirect_to("/");
    }
    let opened = app
        .get("/enter?to=/settings%3Ftab%3D1")
        .header("authorization", &of_app)
        .await;
    // By this id the page is signed out together with the app.
    opened
        .assert_redirect_to("/settings?tab=1")
        .assert_session_has("app_session", "sess_1");
    app.get("/settings").with_cookies_from(&opened).await.assert_ok();

    // The app leaves by itself, so its session is not ended from here.
    app.post("/logout")
        .with_cookies_from(&opened)
        .await
        .assert_redirect_to("/login?left=1");
    clerk.assert_not_sent(|request| request.url().contains("/revoke"));
}

#[laravel::test]
async fn an_app_comes_in_with_the_token_of_its_session(app: Application) {
    let _clerk = clerk("ann@example.com", "verified");
    connect_model().await;
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));
    let of_site = format!("Bearer {}", token(&json!({})));

    app.get("/api/v1/me").await.assert_unauthorized();
    app.get("/api/v1/me")
        .header("authorization", &of_site)
        .await
        .assert_unauthorized();
    let me: Value = app
        .get("/api/v1/me")
        .header("authorization", &of_app)
        .header("accept-language", "ru-RU,ru;q=0.9")
        .await
        .assert_ok()
        .json();
    assert_eq!(me["user"]["email"], "ann@example.com");
    let locale = db::query!("SELECT locale FROM users").scalar::<String>().await.unwrap();
    assert_eq!(locale.as_deref(), Some("ru"));
    assert_eq!(me["models"][0]["name"], "Test model");
    assert_eq!(me["voice"], json!({ "hears": false, "speaks": false }));
    assert_eq!(me["internet"], false);

    let made: Value = app
        .post("/api/v1/chats")
        .header("authorization", &of_app)
        .json(json!({ "client_id": "client-app", "content": "Hi" }))
        .await
        .assert_ok()
        .json();
    let uid = made["uid"].as_str().unwrap();
    let list: Value = app
        .get("/api/v1/chats")
        .header("authorization", &of_app)
        .await
        .assert_ok()
        .json();
    assert_eq!(list["chats"][0]["uid"], uid);
    let question: Option<i64> = db::query!("SELECT min(id) FROM messages").scalar().await.unwrap();
    let question = question.unwrap();
    for path in [
        "library",
        "loops",
        "inbox",
        &format!("chats/{uid}"),
        &format!("chats/{uid}/messages"),
        &format!("chats/{uid}/messages/{question}/download?format=md"),
        &format!("chats/{uid}/queue"),
    ] {
        app.get(format!("/api/v1/{path}"))
            .header("authorization", &of_app)
            .await
            .assert_ok();
    }

    let draft: Value = app
        .put(format!("/api/v1/drafts/{uid}"))
        .header("authorization", &of_app)
        .json(json!({ "content": "Half a question", "version": 0 }))
        .await
        .assert_ok()
        .json();
    assert_eq!(draft["content"], "Half a question");
    let mut wishes: Value = app
        .get("/api/v1/wishes")
        .header("authorization", &of_app)
        .await
        .assert_ok()
        .json();
    assert_eq!(wishes["answer"], true);
    // A page opened before this wish appeared says nothing about it.
    for (sent, kept) in [(json!(false), false), (Value::Null, false), (json!(true), true)] {
        wishes["answer"] = sent;
        app.put("/api/v1/wishes")
            .header("authorization", &of_app)
            .json(wishes.clone())
            .await
            .assert_no_content();
        let now: Value = app.get("/api/v1/wishes").header("authorization", &of_app).await.json();
        assert_eq!(now["answer"], kept);
    }
}

#[laravel::test]
async fn an_app_makes_changes_and_removes_a_folder(app: Application) {
    let _service = clerk("ann@example.com", "verified");
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));

    let made: Value = app
        .post("/api/v1/folders")
        .header("authorization", &of_app)
        .json(json!({ "name": "Trips" }))
        .await
        .assert_ok()
        .json();
    let folder = format!("/api/v1/folders/{}", made["id"]);
    app.put(&folder)
        .header("authorization", &of_app)
        .json(json!({ "name": "Trips", "instructions": "Be brief" }))
        .await
        .assert_no_content();
    let list: Value = app
        .get("/api/v1/chats")
        .header("authorization", &of_app)
        .await
        .assert_ok()
        .json();
    assert_eq!(list["folders"][0]["instructions"], "Be brief");

    app.delete(&folder)
        .header("authorization", &of_app)
        .await
        .assert_no_content();
    app.get(format!("{folder}/files"))
        .header("authorization", &of_app)
        .await
        .assert_not_found();
}

#[laravel::test]
async fn an_app_goes_on_for_free_after_a_yes(app: Application) -> laravel::Result<()> {
    let _clerk = clerk("ann@example.com", "verified");
    let (chosen, gemma) = (connect_model().await, free_model("gemma").await);
    db::query!("INSERT INTO model_roles (role, model_id) VALUES ('fast', {chosen}), ('free', {gemma})")
        .insert()
        .await?;
    db::query!("UPDATE platform SET trial_nano = 0").update().await?;
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));

    for agreed in [false, true] {
        let me: Value = app
            .get("/api/v1/me")
            .header("authorization", &of_app)
            .await
            .assert_ok()
            .json();
        assert_eq!(me["plan"]["over"], true);
        assert_eq!(me["plan"]["free"]["model"]["name"], "gemma");
        assert_eq!(me["plan"]["free"]["agreed"], agreed);
        app.put("/api/v1/consent")
            .header("authorization", &of_app)
            .json(json!({ "free": true }))
            .await
            .assert_no_content();
    }

    app.post("/api/v1/chats")
        .header("authorization", &of_app)
        .json(json!({ "client_id": "client-app", "content": "Hi", "free": true }))
        .await
        .assert_ok();
    Ok(())
}

#[laravel::test]
async fn an_app_starts_a_new_chat_from_an_answer(app: Application) -> laravel::Result<()> {
    let _clerk = clerk("ann@example.com", "verified").allow_stray_requests(["http://127.0.0.1*"]);
    connect_model().await;
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));
    let read = async |path: String| -> Value {
        app.get(format!("/api/v1/{path}"))
            .header("authorization", &of_app)
            .await
            .assert_ok()
            .json()
    };
    let me = read("me".to_owned()).await;
    let user = User::find_or_fail(me["user"]["id"].as_i64().unwrap()).await?;
    let uid = start_chat(&app, &user, "First").await;
    let old = settled(&app, &user, &uid).await;
    let answer = &old[1]["id"];
    let mut started = Vec::new();
    // The first reply was lost, so the app asks again.
    for _ in 0..2 {
        let made: Value = app
            .post(format!("/api/v1/chats/{uid}/messages/{answer}/forks"))
            .header("authorization", &of_app)
            .json(json!({ "client_id": "client-fork" }))
            .await
            .assert_ok()
            .json();
        started.push(made["uid"].as_str().unwrap().to_owned());
    }
    assert_eq!(started[0], started[1]);
    let chats = db::query!("SELECT count(*) FROM chats").scalar::<i64>().await?;
    assert_eq!(chats, Some(2));

    let fork = read(format!("chats/{}", started[0])).await;
    let copied = settled(&app, &user, &started[0]).await;
    assert_eq!(
        fork["origin"],
        json!({ "uid": uid, "title": "First", "message_id": answer, "copied_until": copied[1]["id"] })
    );
    let chat = read(format!("chats/{uid}")).await;
    assert_eq!(chat["origin"], Value::Null);
    assert_eq!(
        chat["forks"],
        json!([{ "message_id": answer, "uid": started[0], "title": "First" }])
    );
    Ok(())
}

#[laravel::test]
async fn an_app_knows_what_an_answer_of_each_model_takes_from_the_plan(app: Application) -> laravel::Result<()> {
    let _clerk = clerk("ann@example.com", "verified");
    connect_model().await;
    let dear = add_model("dear", "chat").await;
    db::query!("UPDATE ai_models SET input_pico = 3 * input_pico, output_pico = 3 * output_pico WHERE id = {dear}")
        .update()
        .await?;
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));
    let me = async || -> Value {
        app.get("/api/v1/me")
            .header("authorization", &of_app)
            .await
            .assert_ok()
            .json()
    };

    let known = me().await;
    let id = known["user"]["id"].as_i64().unwrap();
    let share = comparisons::share(&plans::standing(id).await?).await?.unwrap();
    let taken = |number: usize| known["models"][number]["answer_percent"].as_f64().unwrap();
    assert!(share > 0.0);
    assert!((taken(0) - share).abs() < 1e-9 && (taken(1) - 3.0 * share).abs() < 1e-9);

    let key = laravel::crypt::encrypt_string("sk-own-0123456789")?;
    db::query!("UPDATE platform SET own_keys_open = true").update().await?;
    db::query!(
        "INSERT INTO own_keys (user_id, kind, key_cipher, key_hint, created_at) VALUES ({id}, 'compatible', {key}, '6789', 1)"
    )
    .insert()
    .await?;
    let known = me().await;
    assert_eq!(known["plan"]["own_keys"], true);
    assert_eq!(known["models"][1]["answer_percent"], Value::Null);
    Ok(())
}

const PHONE: &str = "dGVzdF9waG9uZV8x:APA91b_first-phone";
const SECOND_PHONE: &str = "dGVzdF9waG9uZV8y:APA91b_second-phone";

fn with_firebase() -> Application {
    let key = STANDARD.encode(include_bytes!("keys/clerk.der"));
    let lines: Vec<_> = key.as_bytes().chunks(64).map(String::from_utf8_lossy).collect();
    let account = json!({
        "project_id": "chat-test", "client_email": "server@chat-test.test",
        "private_key": format!("-----BEGIN RSA PRIVATE KEY-----\n{}\n-----END RSA PRIVATE KEY-----\n", lines.join("\n")),
    });

    app::testing::configure()
        .with_env("FIREBASE_SERVICE_ACCOUNT", STANDARD.encode(account.to_string()))
        .create()
}

#[laravel::test(app = with_firebase)]
async fn a_phone_gets_notices_until_it_is_gone(app: Application) -> laravel::Result<()> {
    let unknown = json!({ "error": { "details": [{ "fieldViolations": [{ "field": "message.token" }] }] } });
    let gone = json!({ "error": { "details": [{ "errorCode": "UNREGISTERED" }] } });
    let service = clerk("ann@example.com", "verified")
        .with(
            "https://oauth2.googleapis.com/token",
            json!({ "access_token": "let-me-in", "expires_in": 3599, "token_type": "Bearer" }),
        )
        .with(
            "https://fcm.googleapis.com/*",
            client::sequence()
                .push(client::response().status(400).json(unknown))
                .push(client::response().status(404).json(gone)),
        );
    let of_app = format!("Bearer {}", token(&json!({ "azp": null })));
    for (token, status) in [
        (PHONE, 204),
        (SECOND_PHONE, 204),
        ("https://evil.example/a-long-address", 422),
    ] {
        app.post("/api/v1/phones")
            .header("authorization", &of_app)
            .json(json!({ "token": token }))
            .await
            .assert_status(status);
    }
    let user_id = User::all().await?[0].id;
    let message = Message {
        title: "May I?".to_owned(),
        body: "To: Olena".to_owned(),
        link: "/c/abc?at=5".to_owned(),
        unread: 3,
        reference: Some("step:5:call".to_owned()),
        answers: true,
    };

    db::query!("UPDATE users SET blocked_at = CURRENT_TIMESTAMP")
        .update()
        .await?;
    push::send(user_id, &message).await?;
    service.assert_not_sent(|request| request.url().starts_with("https://fcm.googleapis.com/"));
    db::query!("UPDATE users SET blocked_at = NULL").update().await?;

    phones::send(user_id, &message).await?;
    phones::send(user_id, &message).await?;

    service.assert_sent(|request| {
        request.url() == "https://fcm.googleapis.com/v1/projects/chat-test/messages:send"
            && request.header("authorization") == Some("Bearer let-me-in")
            && request.json::<Value>().is_ok_and(|sent| {
                sent["message"]
                    == json!({
                        "token": PHONE,
                        "data": {
                            "title": "May I?", "body": "To: Olena", "link": "/c/abc?at=5", "reference": "step:5:call",
                            "unread": "3", "answers": "true",
                        },
                        "android": { "priority": "HIGH" },
                    })
            })
    });
    let left = db::query!("SELECT count(*) FROM phones").scalar::<i64>().await?;
    assert_eq!(left, Some(0));
    Ok(())
}

#[laravel::test]
async fn a_phone_is_let_go_with_its_sign_in(app: Application) -> laravel::Result<()> {
    let _clerk = clerk("ann@example.com", "verified");
    for (sid, phone) in [("sess_1", PHONE), ("sess_2", SECOND_PHONE)] {
        app.post("/api/v1/phones")
            .header(
                "authorization",
                format!("Bearer {}", token(&json!({ "azp": null, "sid": sid }))),
            )
            .json(json!({ "token": phone }))
            .await
            .assert_no_content();
    }

    // Clerk says so when the time of a session is over.
    let event = json!({ "type": "session.ended", "data": { "id": "sess_1", "user_id": "user_1" } });
    tell(&app, &event, b"secret").await.assert_no_content();

    let left = db::query!("SELECT string_agg(token, ',') FROM phones")
        .scalar::<String>()
        .await?;
    assert_eq!(left.as_deref(), Some(SECOND_PHONE));
    Ok(())
}
