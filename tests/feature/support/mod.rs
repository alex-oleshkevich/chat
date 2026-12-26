#![allow(dead_code)]

use std::time::Duration;

use app::actions::accounts;
use app::actions::identity::Profile;
use app::models::User;
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

pub async fn person(email: &str) -> User {
    accounts::register(&Profile {
        clerk_id: format!("user_{email}"),
        email: email.to_owned(),
        name: "Ann".to_owned(),
    })
    .await
    .unwrap()
}

/// What an answer cost, with how the sum was found.
pub async fn bill(message: &Value) -> (i64, String) {
    let id = message["id"].as_i64().unwrap();
    let row = db::query!(
        "SELECT coalesce(sum(cost_nano), 0) AS cost, coalesce(max(cost_source), '') AS source FROM usage_calls WHERE message_id = {id}"
    )
    .select_one()
    .await
    .unwrap()
    .unwrap();

    (row.try_get("cost").unwrap(), row.try_get("source").unwrap())
}

pub async fn add_model(slug: &str, purpose: &str) -> i64 {
    db::query!(
        "INSERT INTO ai_models (provider_id, slug, name, kind, unit_nano, input_pico, output_pico, cache_read_pico, cache_write_pico, created_at)
         SELECT id, {slug}, {slug}, {purpose}, 1000000, 1000000, 5000000, 100000, 1250000, 2 FROM providers LIMIT 1 RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap()
    .unwrap()
}

pub async fn connect_model() -> i64 {
    let base_url = provider().await;
    let provider = db::query!(
        "INSERT INTO providers (kind, name, base_url, key_hint, created_at)
         VALUES ('compatible', 'Local', {base_url}, '', 1) RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap();

    db::query!(
        "INSERT INTO ai_models (provider_id, slug, name, input_pico, output_pico, cache_read_pico, cache_write_pico, is_default, created_at)
         VALUES ({provider}, 'test-model', 'Test model', 1000000, 5000000, 100000, 1250000, 1, 1) RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap()
    .unwrap()
}

/// A Chat Completions server that answers "Hello world" and behaves by the words in the last question:
/// "silent" never says a word, "slow" stalls after the first one, "limit" repeats the output limit it was given,
/// "broken" rejects the key, "cut" hits the output limit, "make a page" calls the tool that creates one, a "previous_result"
/// has not changed, and euros in the memory are told. A request without a stream wants a form and gets a plan.
/// The model "spare-model" is never broken, every recording says "Buy bread" and every text sounds as "sound".
async fn provider() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());

    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(serve(socket));
        }
    });

    url
}

async fn serve(mut socket: TcpStream) {
    let mut request = Vec::new();
    let body = loop {
        let mut chunk = [0; 4096];
        let read = socket.read(&mut chunk).await.unwrap_or(0);
        if read == 0 {
            return;
        }
        request.extend_from_slice(&chunk[..read]);
        let text = String::from_utf8_lossy(&request).into_owned();
        if let Some((head, _)) = text.split_once("\r\n\r\n")
            && head.contains("/audio/")
        {
            return voice(socket, head, request.len()).await;
        }
        if let Some(body) = text
            .split_once("\r\n\r\n")
            .and_then(|(_, body)| serde_json::from_str::<Value>(body).ok())
        {
            break body;
        }
    };
    if let Some(texts) = body["input"].as_array() {
        let near = |text: &str, words: &[&str]| f32::from(u8::from(words.iter().any(|word| text.contains(word))));
        let data: Vec<Value> = texts
            .iter()
            .map(|text| text.as_str().unwrap())
            .map(|text| json!({ "embedding": [near(text, &["price", "discount", "cheap"]), near(text, &["cat", "pet"]), 0.01] }))
            .collect();
        answer_json(&mut socket, &json!({ "data": data, "usage": { "total_tokens": 1000 } })).await;
        return;
    }
    let messages = body["messages"].as_array().unwrap();
    let after_tool = messages.last().unwrap()["role"] == "tool";
    let question = messages.last().unwrap()["content"]
        .as_str()
        .unwrap_or_default()
        .to_owned();

    if question.contains("broken") && body["model"] != "spare-model" {
        let _ = socket
            .write_all(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}")
            .await;
        return;
    }

    if body["stream"] != true {
        let plan = json!({
            "title": "Price watch", "prompt": "Tell the price", "only_changes": false,
            "cadence": { "every": "week", "time": "09:00", "weekdays": [1], "month_day": 0 },
        });
        let answer = json!({
            "model": "test-model", "usage": { "prompt_tokens": 100, "completion_tokens": 10 },
            "choices": [{ "index": 0, "finish_reason": "stop", "message": { "role": "assistant", "content": plan.to_string() } }],
        });
        answer_json(&mut socket, &answer).await;
        return;
    }

    let _ = socket
        .write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n")
        .await;
    let delta = |text: &str| json!({ "choices": [{ "delta": { "content": text } }] });
    let usage =
        json!({ "prompt_tokens": 100, "completion_tokens": 10, "prompt_tokens_details": { "cached_tokens": 40 } });
    if question.contains("make a page") && !after_tool {
        let page = json!({ "kind": "page", "title": "Cups", "content": "<h1>Cups</h1>" }).to_string();
        let call = json!({ "index": 0, "id": "call_1", "type": "function", "function": { "name": "create_artifact", "arguments": page } });
        let _ = send(
            &mut socket,
            &json!({ "choices": [{ "delta": { "tool_calls": [call] } }] }),
        )
        .await;
        let _ = send(
            &mut socket,
            &json!({ "choices": [{ "delta": {}, "finish_reason": "tool_calls" }] }),
        )
        .await;
        let _ = send(&mut socket, &json!({ "choices": [], "usage": usage })).await;
        let _ = socket.write_all(b"data: [DONE]\n\n").await;
        return;
    }
    if question.contains("silent") {
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
    if question.contains("limit") {
        let _ = send(&mut socket, &delta(&format!("limit {} ", body["max_tokens"]))).await;
    }
    if question.contains("previous_result") {
        let _ = send(&mut socket, &delta("NOTHING_NEW")).await;
        let _ = send(
            &mut socket,
            &json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }], "usage": usage }),
        )
        .await;
        let _ = socket.write_all(b"data: [DONE]\n\n").await;
        return;
    }
    let _ = send(&mut socket, &delta("Hello")).await;
    if messages[0]["content"]
        .as_str()
        .is_some_and(|rules| rules.contains("Prices in euros"))
    {
        let _ = send(&mut socket, &delta(" knows euros")).await;
    }
    if question.contains("slow") {
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
    let _ = send(
        &mut socket,
        &delta(&format!(" world after {} turns", messages.len() - 1)),
    )
    .await;
    let reason = if question.contains("cut") { "length" } else { "stop" };
    let _ = send(
        &mut socket,
        &json!({ "choices": [{ "delta": {}, "finish_reason": reason }] }),
    )
    .await;
    let _ = send(&mut socket, &json!({ "choices": [], "usage": usage })).await;
    let _ = socket.write_all(b"data: [DONE]\n\n").await;
}

async fn answer_json(socket: &mut TcpStream, answer: &Value) {
    let answer = answer.to_string();
    let head = format!(
        "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
        answer.len()
    );
    let _ = socket.write_all((head + &answer).as_bytes()).await;
}

async fn voice(mut socket: TcpStream, head: &str, mut read: usize) {
    let length: usize = head
        .lines()
        .find_map(|line| line.to_lowercase().strip_prefix("content-length: ")?.parse().ok())
        .unwrap();
    while read < head.len() + 4 + length {
        read += socket.read(&mut [0; 4096]).await.unwrap();
    }
    let (kind, answer) = if head.contains("/audio/speech") {
        ("audio/mpeg", "sound")
    } else {
        ("application/json", r#"{"text":"Buy bread"}"#)
    };
    let length = answer.len();
    let _ = socket
        .write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{answer}").as_bytes())
        .await;
}

async fn send(socket: &mut TcpStream, payload: &Value) -> std::io::Result<()> {
    socket.write_all(format!("data: {payload}\n\n").as_bytes()).await?;
    socket.flush().await
}

pub async fn start_chat(app: &Application, user: &User, text: &str) -> String {
    let response = app
        .post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": format!("client-{text}"), "content": text }))
        .await;
    let created: Value = response.assert_ok().json();

    created["uid"].as_str().unwrap().to_owned()
}

/// Waits until no answer is being written, then returns the visible branch.
pub async fn settled(app: &Application, user: &User, uid: &str) -> Vec<Value> {
    for _ in 0..200 {
        let page: Value = app
            .get(format!("/c/{uid}/messages"))
            .acting_as(user)
            .json(json!({}))
            .await
            .json();
        let messages = page["messages"].as_array().unwrap().clone();
        if messages.iter().all(|message| message["status"] != "streaming") {
            return messages;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    panic!("the answer never finished");
}
