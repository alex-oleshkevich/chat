use crate::support::{connect_model, person, settled, start_chat};
use app::actions::connectors::Secret;
use app::models::{Seat, User};
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const BITRIX: &str = "https://mcp.bitrix24.com/mcp/";
const NOTION: &str = "https://mcp.notion.com/mcp";
const FIGMA: &str = "https://mcp.figma.com/mcp";

async fn admin() -> Value {
    db::query!(
        "INSERT INTO admins (name, email, password, version, created_at) VALUES ('Rita', 'rita@example.com', 'x', 1, 1)"
    )
    .insert()
    .await
    .unwrap();
    let id = db::query!("SELECT id FROM admins").scalar::<i64>().await.unwrap();

    json!({ "admin": [id, 1, i64::MAX] })
}

async fn offered(app: &Application, user: &User) -> Vec<String> {
    let mut urls = Vec::new();
    app.get("/connections")
        .acting_as(user)
        .await
        .assert_inertia()
        .satisfies("catalog", |offers: Vec<Value>| {
            urls = offers
                .iter()
                .map(|offer| offer["url"].as_str().unwrap().to_owned())
                .collect();
            true
        });

    urls
}

async fn living_in(user: &User, timezone: &str) -> User {
    let id = user.id;
    db::query!("UPDATE users SET timezone = {timezone} WHERE id = {id}")
        .update()
        .await
        .unwrap();

    User::find_or_fail(id).await.unwrap()
}

#[laravel::test]
async fn an_admin_decides_what_is_offered_and_where(app: Application) {
    let shift = admin().await;
    let ann = living_in(&person("ann@example.com").await, "Europe/Minsk").await;
    let before = offered(&app, &ann).await;
    assert!(before.contains(&NOTION.to_owned()));
    assert!(!before.contains(&BITRIX.to_owned()));

    for (url, on, countries) in [(BITRIX, true, json!(["BY", "UA"])), (NOTION, false, json!([]))] {
        app.put("/admin/connections")
            .with_session(shift.clone())
            .json(json!({ "url": url, "on": on, "countries": countries }))
            .await
            .assert_status(204);
    }

    let after = offered(&app, &ann).await;
    assert!(after.contains(&BITRIX.to_owned()));
    assert!(!after.contains(&NOTION.to_owned()));
    let in_kyiv = living_in(&ann, "Europe/Kiev").await;
    assert!(offered(&app, &in_kyiv).await.contains(&BITRIX.to_owned()));
    let in_warsaw = living_in(&ann, "Europe/Warsaw").await;
    assert!(!offered(&app, &in_warsaw).await.contains(&BITRIX.to_owned()));
    let nowhere = person("bob@example.com").await;
    assert!(!offered(&app, &nowhere).await.contains(&BITRIX.to_owned()));
}

#[laravel::test]
async fn only_a_known_service_and_country_can_be_chosen(app: Application) {
    let shift = admin().await;
    for (url, countries, status) in [
        ("https://example.com/mcp", json!([]), 404),
        (NOTION, json!(["XX"]), 422),
        (FIGMA, json!([]), 422),
    ] {
        app.put("/admin/connections")
            .with_session(shift.clone())
            .json(json!({ "url": url, "on": true, "countries": countries }))
            .await
            .assert_status(status);
    }
    app.assert_database_count("offers", 0).await;

    db::query!("INSERT INTO connector_clients (host, client_id) VALUES ('mcp.figma.com', 'ours')")
        .insert()
        .await
        .unwrap();
    let ann = person("ann@example.com").await;
    assert!(offered(&app, &ann).await.contains(&FIGMA.to_owned()));
}

#[laravel::test]
async fn customers_do_not_choose_what_is_offered(app: Application) {
    let ann = person("ann@example.com").await;
    app.get("/admin/connections")
        .acting_as(&ann)
        .await
        .assert_redirect_to("/admin/login");
    app.put("/admin/connections")
        .acting_as(&ann)
        .form([("url", NOTION), ("on", "false")])
        .await
        .assert_redirect_to("/admin/login");
    app.assert_database_count("offers", 0).await;
}

/// A service that knows two keys, and lets anybody in at `/open`. It hides its actions from the key `half`, and repeats
/// the key `echo` in its answer. Its words have the letter that Postgres does not take.
async fn service() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let site = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut request = Vec::new();
                let (head, body) = loop {
                    let mut chunk = [0; 4096];
                    let read = socket.read(&mut chunk).await.unwrap_or(0);
                    if read == 0 {
                        return;
                    }
                    request.extend_from_slice(&chunk[..read]);
                    let text = String::from_utf8_lossy(&request).into_owned();
                    if let Some((head, body)) = text.split_once("\r\n\r\n") {
                        let head = head.to_lowercase();
                        let length = head
                            .lines()
                            .find_map(|line| line.strip_prefix("content-length: ")?.parse().ok())
                            .unwrap_or(0);
                        if body.len() >= length {
                            break (head, body.to_owned());
                        }
                    }
                };
                let let_in =
                    head.starts_with("post /open ") || head.contains("x-key: first") || head.contains("x-key: second");
                let question: Value = serde_json::from_str(&body).unwrap_or_default();
                let result = match question["method"].as_str() {
                    Some("initialize") => json!({
                        "protocolVersion": "2025-06-18", "capabilities": { "tools": {} },
                        "serverInfo": { "name": "Sto\0ck", "version": "1" },
                    }),
                    Some("tools/list") => json!({ "tools": [
                        { "name": "find", "description": "Finds\0 boxes", "inputSchema": { "type": "object" } },
                        { "name": "lo\0se", "inputSchema": { "type": "object" } },
                    ] }),
                    Some("tools/call") => json!({
                        "content": [{ "type": "text", "text": "Two\0 boxes" }],
                        "isError": !head.contains(&format!("x-key: {}", question["params"]["arguments"]["key"].as_str().unwrap())),
                    }),
                    _ => Value::Null,
                };
                let half = head.contains("x-key: half") && question["method"] != "tools/list";
                let (status, body) = if question["params"]["protocolVersion"] == "2026-07-28" {
                    ("422 Unprocessable Entity", String::new())
                } else if head.contains("x-key: echo") {
                    ("500 Internal Server Error", head.clone())
                } else if !let_in && !half {
                    ("401 Unauthorized", String::new())
                } else if result.is_null() {
                    ("202 Accepted", String::new())
                } else {
                    let answer = json!({ "jsonrpc": "2.0", "id": question["id"], "result": result });
                    ("200 OK", answer.to_string())
                };
                let length = body.len();
                let answer = format!(
                    "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{body}"
                );
                let _ = socket.write_all(answer.as_bytes()).await;
            });
        }
    });

    site
}

#[laravel::test]
async fn an_own_service_is_entered_the_way_the_person_says(app: Application) {
    let site = service().await;
    let ann = person("ann@example.com").await;
    let add = async |path: &str, more: Value| {
        let mut form = json!({ "url": format!("{site}{path}") });
        form.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());

        app.post("/connections").acting_as(&ann).json(form).await
    };

    add("/open", json!({ "auth": "none" })).await.assert_ok();
    add("/mcp", json!({ "auth": "header", "header": "X-Key", "key": "first" }))
        .await
        .assert_ok();
    for (path, refused) in [
        ("/mcp", json!({ "auth": "none" })),
        ("/mcp", json!({ "auth": "header", "header": "X-Key", "key": "wrong" })),
        ("/mcp", json!({ "auth": "header", "header": "X-Key", "key": "half" })),
        ("/mcp", json!({ "auth": "header", "header": "X-Key" })),
        // It opens without a sign-in, but the person asked for one, and there is none.
        ("/open", json!({ "auth": "oauth" })),
    ] {
        add(path, refused).await.assert_status(422);
    }

    let list = app.get("/connections/list").acting_as(&ann).await.assert_ok().json();
    let entered: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|item| (item["name"].as_str().unwrap(), item["auth"].as_str().unwrap()))
        .collect();
    assert_eq!(entered, [("Stock", "none"), ("Stock", "key")]);
}

#[laravel::test]
async fn a_new_key_replaces_the_old_one_only_when_it_works(app: Application) {
    let site = service().await;
    let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
    let added = app
        .post("/connections")
        .acting_as(&ann)
        .json(json!({ "url": format!("{site}/mcp"), "auth": "header", "header": "X-Key", "key": "first" }))
        .await
        .assert_ok()
        .json();
    let base = format!("/connections/{}", added["uid"].as_str().unwrap());
    let sealed = async || {
        db::query!("SELECT secret_cipher FROM connections")
            .scalar::<String>()
            .await
            .unwrap()
            .unwrap()
    };
    let first = sealed().await;

    let replace = async |user: &User, key: &str| {
        app.put(format!("{base}/key"))
            .acting_as(user)
            .json(json!({ "key": key }))
            .await
    };
    replace(&bob, "second").await.assert_not_found();
    for key in ["wrong", "half"] {
        replace(&ann, key).await.assert_status(422);
        assert_eq!(sealed().await, first);
    }

    db::query!("UPDATE connections SET status = 'login'")
        .update()
        .await
        .unwrap();
    replace(&ann, "second").await.assert_status(204);
    assert_ne!(sealed().await, first);
    app.post(format!("{base}/check"))
        .acting_as(&ann)
        .await
        .assert_status(204);
    let seat = Seat::of(&ann).await.unwrap();
    let found = app::actions::connections::all(&ann, &seat).await.unwrap();
    assert_eq!(found[0].status, "ok");
}

#[laravel::test]
async fn others_see_neither_the_key_nor_the_address_of_a_shared_service(app: Application) {
    let site = service().await;
    let ann = person("ann@example.com").await;
    app.post("/connections")
        .acting_as(&ann)
        .json(json!({ "url": format!("{site}/mcp?token=secret"), "auth": "header", "header": "X-Key", "key": "first" }))
        .await
        .assert_ok();
    let seat = Seat::of(&ann).await.unwrap();
    let connection = app::actions::connections::all(&ann, &seat).await.unwrap().remove(0);
    Secret::with_key(Some("echo"), Some("X-Key"))
        .save(connection.id)
        .await
        .unwrap();
    app::actions::connections::check(&connection).await.unwrap();

    let list = app.get("/connections/list").acting_as(&ann).await.assert_ok().json();
    assert_eq!(list[0]["url"], json!(site));
    assert_eq!(list[0]["problem"], json!("HTTP 500"));
}

#[laravel::test]
async fn a_forgotten_service_does_not_get_its_key_back(app: Application) {
    let site = service().await;
    let ann = person("ann@example.com").await;
    let added = app
        .post("/connections")
        .acting_as(&ann)
        .json(json!({ "url": format!("{site}/mcp"), "auth": "header", "header": "X-Key", "key": "first" }))
        .await
        .assert_ok()
        .json();
    let seat = Seat::of(&ann).await.unwrap();
    let connection = app::actions::connections::all(&ann, &seat).await.unwrap().remove(0);
    let secret = Secret::of(connection.id).await.unwrap();
    app.delete(format!("/connections/{}", added["uid"].as_str().unwrap()))
        .acting_as(&ann)
        .await
        .assert_status(204);

    assert!(secret.save(connection.id).await.is_err());
    let kept = db::query!("SELECT secret_cipher FROM connections")
        .scalar::<Option<String>>()
        .await
        .unwrap()
        .flatten();
    assert_eq!(kept, None);
}

#[test]
fn an_answer_of_a_service_does_not_show_the_key() {
    let mut answer = json!({ "count": 12345678, "12345678": ["Invalid key 12345678"], "sent": "Bearer 12345678" });
    Secret::with_key(Some("Bearer 12345678"), None).hide(&mut answer);
    assert_eq!(
        answer,
        json!({ "count": 12345678, "12345678": ["Invalid key …"], "sent": "…" })
    );
}

#[laravel::test]
async fn a_tool_uses_the_account_it_is_named_after(app: Application) {
    let site = service().await;
    let ann = person("ann@example.com").await;
    connect_model().await;
    for (name, key) in [("Work", "first"), ("Home", "second")] {
        app.post("/connections")
            .acting_as(&ann)
            .json(
                json!({ "url": format!("{site}/mcp"), "name": name, "auth": "header", "header": "X-Key", "key": key }),
            )
            .await
            .assert_ok();
    }
    db::query!("UPDATE connection_tools SET permission = 'auto', reads_only = true")
        .update()
        .await
        .unwrap();

    for (tool, key) in [("home_find", "second"), ("work_find", "first")] {
        let uid = start_chat(
            &app,
            &ann,
            &format!("please {tool} {}", json!({ "about": "bo\0xes", "key": key })),
        )
        .await;
        settled(&app, &ann, &uid).await;
    }

    let used = db::query!(
        "SELECT string_agg(c.name || ' ' || k.words || ' ' || k.status, ', ' ORDER BY k.id) FROM connection_calls k
         JOIN connections c ON c.id = k.connection_id"
    )
    .scalar::<String>()
    .await
    .unwrap();
    assert_eq!(used.as_deref(), Some("Home boxes done, Work boxes done"));
}

#[laravel::test]
async fn another_address_of_a_listed_site_is_not_the_listed_service(app: Application) {
    let ann = person("ann@example.com").await;
    let (user_id, workspace_id) = (ann.id, Seat::of(&ann).await.unwrap().workspace_id);
    for (order, url) in (0_i64..).zip(["https://mcp.miro.com/", "https://mcp.miro.com/custom?token=secret"]) {
        db::query!(
            "INSERT INTO connections (uid, workspace_id, user_id, name, url, icon, auth, status, created_at)
             VALUES ({url}, {workspace_id}, {user_id}, 'Miro', {url}, '', 'oauth', 'ok', {order})"
        )
        .insert()
        .await
        .unwrap();
    }

    let list = app.get("/connections/list").acting_as(&ann).await.assert_ok().json();

    assert_eq!(list[0]["listed"], json!(true));
    assert_eq!(list[1]["listed"], json!(false));
    assert_eq!(list[1]["url"], json!("https://mcp.miro.com"));
}
