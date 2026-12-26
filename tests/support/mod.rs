#![allow(dead_code)]

use std::time::Duration;

use app::actions::accounts;
use app::models::User;
use laravel::db;
use laravel::hash::Password;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

pub async fn person(email: &str) -> User {
    let password: Password = serde_json::from_value(json!("correct horse battery")).unwrap();
    let mut user = accounts::register("Ann", email, &password).await.unwrap();
    laravel::model::update!(user {
        email_verified_at: laravel::now()
    })
    .await
    .unwrap();

    user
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
/// "broken" rejects the key, "cut" hits the output limit.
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
        if let Some(body) = text
            .split_once("\r\n\r\n")
            .and_then(|(_, body)| serde_json::from_str::<Value>(body).ok())
        {
            break body;
        }
    };
    let messages = body["messages"].as_array().unwrap();
    let question = messages.last().unwrap()["content"].as_str().unwrap().to_owned();

    if question.contains("broken") {
        let _ = socket
            .write_all(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}")
            .await;
        return;
    }

    let _ = socket
        .write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n")
        .await;
    let delta = |text: &str| json!({ "choices": [{ "delta": { "content": text } }] });
    if question.contains("silent") {
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
    if question.contains("limit") {
        let _ = send(&mut socket, &delta(&format!("limit {} ", body["max_tokens"]))).await;
    }
    let _ = send(&mut socket, &delta("Hello")).await;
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
    let usage =
        json!({ "prompt_tokens": 100, "completion_tokens": 10, "prompt_tokens_details": { "cached_tokens": 40 } });
    let _ = send(&mut socket, &json!({ "choices": [], "usage": usage })).await;
    let _ = socket.write_all(b"data: [DONE]\n\n").await;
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
