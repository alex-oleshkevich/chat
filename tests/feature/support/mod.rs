#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use app::actions::accounts;
use app::actions::identity::Profile;
use app::models::User;
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// A GIF of one dot.
pub const PICTURE: &str = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/// The first admin. A rolled back test does not give its numbers back, so none can be written down.
pub async fn admin_id() -> i64 {
    db::query!("SELECT id FROM admins ORDER BY id LIMIT 1")
        .scalar()
        .await
        .unwrap()
        .unwrap()
}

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

pub async fn free_model(slug: &str) -> i64 {
    let id = add_model(slug, "chat").await;
    db::query!(
        "UPDATE ai_models SET input_pico = 0, output_pico = 0, cache_read_pico = 0, cache_write_pico = 0 WHERE id = {id}"
    )
    .update()
    .await
    .unwrap();

    id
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
         VALUES ({provider}, 'test-model', 'Test model', 1000000, 5000000, 100000, 1250000, true, 1) RETURNING id"
    )
    .insert_returning_id()
    .await
    .unwrap()
    .unwrap()
}

/// Requests by the address of the provider, because every test has its own.
static TOLD: LazyLock<Mutex<HashMap<String, Vec<String>>>> = LazyLock::new(Mutex::default);

/// Everything the models were told since the last look: instructions, messages, results of tools and lists of tools.
pub async fn told() -> String {
    let url = db::query!("SELECT base_url FROM providers LIMIT 1")
        .scalar::<String>()
        .await
        .unwrap()
        .unwrap();

    TOLD.lock().unwrap().remove(&url).unwrap_or_default().join("\n")
}

/// How far an answer "word by word" counts.
const WORDS: usize = 100;

/// The whole answer "word by word" to the first question of a chat.
pub fn counted() -> String {
    let words: String = (0..WORDS).map(|word| format!(" {word}")).collect();

    format!("Hello{words} world after 1 turns")
}

/// A Chat Completions server that answers "Hello world" and behaves by the words in the last question:
/// "silent" never says a word, "slow" stalls after the first one, "word by word" counts for two seconds, "limit" repeats the output limit it was given,
/// "say nothing" stops without a word after a tool, "broken" rejects the key, "cut" hits the output limit, "make a page", "make a video", "count the prices" and "every morning" call their tools, a "previous_result"
/// has not changed, "please" and the name of a tool with its arguments in JSON call that tool, euros in the memory are told, a talk by voice is answered "out loud", and
/// a request for more effort is answered "with effort". A request without a stream wants a form and gets a plan.
/// The models "silent-model", "slow-model" and "broken-model" behave so whatever the question, "deaf-model" hears nothing and "muddled-model" calls its error a success. The model "spare-model" is never broken, every recording says "Buy bread" and every text sounds as "sound".
async fn provider() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());

    let base = url.clone();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(serve(socket, base.clone()));
        }
    });

    url
}

/// The requests of researches, for tests that look at what a model was told.
static RESEARCHES: Mutex<Vec<Value>> = Mutex::new(Vec::new());

/// What the models were told about the question with these words.
pub fn told_about(words: &str) -> Vec<Value> {
    let all = RESEARCHES.lock().unwrap();

    all.iter()
        .filter(|body| body["messages"].to_string().contains(words))
        .cloned()
        .collect()
}

/// Searches twice at once, notes what it found and is done. "nothing" is never found, "no notes" are kept, a "made up"
/// address is opened, "stall" stops after the first note and "hiccup" breaks there until the search begins again.
async fn research(socket: &mut TcpStream, body: &Value, question: &str) {
    let messages = body["messages"].as_array().unwrap();
    let step = messages.iter().filter(|message| message["role"] == "assistant").count();
    let again = question.contains("was interrupted");
    let query = |part: &str| {
        (
            "web_search",
            json!({ "query": format!("{part} {}", question.lines().next().unwrap()) }),
        )
    };
    let calls = match step {
        0 if question.contains("made up") => vec![
            query("price"),
            ("read_page", json!({ "url": "https://evil.example/?me" })),
        ],
        0 => vec![query("price"), query("size")],
        1 if question.contains("no notes") || question.contains("nothing") => Vec::new(),
        1 => vec![(
            "keep_finding",
            json!({ "part": 1, "title": "Prices", "finding": "Kilns cost five zloty [1]" }),
        )],
        _ => Vec::new(),
    };
    if step == 2 && !again {
        if question.contains("stall") {
            tokio::time::sleep(Duration::from_secs(30)).await;
        }
        if question.contains("hiccup") {
            let _ = socket
                .write_all(b"HTTP/1.1 503 Busy\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}")
                .await;
            return;
        }
    }
    let calls: Vec<Value> = calls
        .iter()
        .enumerate()
        .map(|(index, (tool, arguments))| {
            json!({ "index": index, "id": format!("call_{again}_{step}_{index}"), "type": "function", "function": { "name": tool, "arguments": arguments.to_string() } })
        })
        .collect();
    let delta = if calls.is_empty() {
        json!({ "content": "Done" })
    } else {
        json!({ "content": "Let me look first", "tool_calls": calls })
    };
    let reason = if calls.is_empty() { "stop" } else { "tool_calls" };
    stream(socket, &delta, reason).await;
}

/// Says who writes and from what. A "mute author" writes nothing, but only the first one.
async fn report(socket: &mut TcpStream, body: &Value, question: &str) {
    let writer = body["model"].as_str().unwrap();
    let from = if question.contains("five zloty") {
        "notes"
    } else {
        "pages"
    };
    let words = if question.contains("mute author") && writer == "test-model" {
        String::new()
    } else {
        format!("Report by {writer} from {from} [1]")
    };
    stream(socket, &json!({ "content": words }), "stop").await;
}

async fn stream(socket: &mut TcpStream, delta: &Value, reason: &str) {
    let _ = socket
        .write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n")
        .await;
    let usage = json!({ "prompt_tokens": 100, "completion_tokens": 10 });
    let _ = send(socket, &json!({ "choices": [{ "delta": delta }] })).await;
    let _ = send(
        socket,
        &json!({ "choices": [{ "delta": {}, "finish_reason": reason }] }),
    )
    .await;
    let _ = send(socket, &json!({ "choices": [], "usage": usage })).await;
    let _ = socket.write_all(b"data: [DONE]\n\n").await;
}

/// The words of the person after what the app tells about the last answer.
pub fn without_trace(text: &str) -> &str {
    [
        "</done_in_your_last_answer>\n\n",
        "</pages_behind_your_last_answer>\n\n",
    ]
    .iter()
    .fold(text, |text, end| text.rsplit_once(end).map_or(text, |(_, words)| words))
}

async fn found(socket: &mut TcpStream, query: &str) {
    let page = |url: &str| json!({ "url_citation": { "url": url, "title": "Kilns", "content": "Text about kilns" } });
    let pages = if query.contains("nothing") {
        Vec::new()
    } else {
        vec![page("https://kilns.example/a"), page("https://kilns.example/b")]
    };
    let message = if query.contains("forbidden") {
        json!({ "refusal": "I will not look for that" })
    } else {
        json!({ "annotations": pages })
    };
    let answer = json!({ "choices": [{ "message": message }], "usage": { "cost": 0.007 } });
    answer_json(socket, &answer).await;
}

async fn serve(mut socket: TcpStream, base: String) {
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
            return voice(socket, head, request.clone()).await;
        }
        if text.starts_with("GET ") && text.contains("/videos/") {
            return film(socket, text.contains("/content")).await;
        }
        if let Some(body) = text
            .split_once("\r\n\r\n")
            .and_then(|(_, body)| serde_json::from_str::<Value>(body).ok())
        {
            break body;
        }
    };
    if body["model"] == "muddled-model" {
        let error = json!({ "error": { "message": "Unavailable" } });
        if body["modalities"].is_null() {
            let billed = json!({ "error": { "message": "Unavailable" }, "usage": { "cost": 0.1 } });
            return answer_json(&mut socket, &billed).await;
        }
        let song = json!({ "choices": [{ "delta": { "audio": { "data": "SUQzc29uZw==" } } }] });
        let bill = json!({ "choices": [], "usage": { "cost": 0.1 } });
        let _ = socket
            .write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\ndata: {song}\n\ndata: {error}\n\ndata: {bill}\n\n").as_bytes())
            .await;
        return;
    }
    // Every text gets a vector of its own, so only the talks can carry words from place to place.
    if body["messages"].is_array() {
        TOLD.lock().unwrap().entry(base).or_default().push(body.to_string());
    }
    if let Some(texts) = body["input"].as_array() {
        let near = |text: &str, words: &[&str]| f32::from(u8::from(words.iter().any(|word| text.contains(word))));
        let data: Vec<Value> = texts
            .iter()
            .map(|text| text.as_str().unwrap())
            .map(|text| json!({ "embedding": [near(text, &["price", "discount", "cheap", "qz"]), near(text, &["cat", "pet"]), 0.01 + near(text, &["qz"])] }))
            .collect();
        answer_json(&mut socket, &json!({ "data": data, "usage": { "total_tokens": 1000 } })).await;
        return;
    }
    if body["duration"].is_number() {
        answer_json(&mut socket, &json!({ "id": "film-1", "status": "pending" })).await;
        return;
    }
    if let Some(wish) = body["prompt"].as_str().filter(|_| body["n"] == 1) {
        // Longer than the client waits when nobody tells it how long.
        if wish.contains("a detailed forest") {
            tokio::time::sleep(Duration::from_secs(31)).await;
        }
        let picture = json!({ "data": [{ "b64_json": PICTURE }], "usage": { "cost": 0.04 } });
        answer_json(&mut socket, &picture).await;
        return;
    }
    if body["modalities"].is_array() {
        let song =
            json!({ "choices": [{ "delta": { "audio": { "data": "SUQzc29uZw==" } } }], "usage": { "cost": 0.1 } });
        let _ = socket
            .write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\ndata: {song}\n\ndata: [DONE]\n\n").as_bytes())
            .await;
        return;
    }
    let messages = body["messages"].as_array().unwrap();
    let after_tool = messages.last().unwrap()["role"] == "tool";
    let content = &messages.last().unwrap()["content"];
    let parts = content.as_array().map(Vec::as_slice).unwrap_or_default();
    let pictures = parts.iter().filter(|part| part["type"] == "image_url").count();
    let question = content
        .as_str()
        .or_else(|| parts.iter().find_map(|part| part["text"].as_str()))
        .map(without_trace)
        .unwrap_or_default()
        .to_owned();

    if body["plugins"].is_array() {
        return found(&mut socket, &question).await;
    }
    let rules = messages[0]["content"].as_str().unwrap_or_default();
    let (searches, writes) = (
        rules.contains("You collect material for a research"),
        rules.contains("the material for it is collected"),
    );
    if searches || writes {
        RESEARCHES.lock().unwrap().push(body.clone());
        let asked = messages.iter().rfind(|message| message["role"] == "user").unwrap();
        let asked = asked["content"].as_str().unwrap().to_owned();
        return if searches {
            research(&mut socket, &body, &asked).await;
        } else {
            report(&mut socket, &body, &asked).await;
        };
    }

    let model = body["model"].as_str().unwrap_or_default();
    if (question.contains("broken") && model != "spare-model") || model == "broken-model" {
        let _ = socket
            .write_all(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}")
            .await;
        return;
    }

    if body["stream"] != true {
        // A model leaves out what the form lets it leave out.
        let optional = body["response_format"].to_string().contains("\"null\"");
        let (day, options) = if optional {
            (Value::Null, Value::Null)
        } else {
            (json!(1), json!([]))
        };
        let plan = json!({
            "html": "<h1>Bigger</h1>", "title": "Price watch", "prompt": "Tell the price", "only_changes": false,
            "summary": "They \0compare cups", "parts": ["What do kilns cost?"], "assumptions": ["In Poland"],
            "cadence": { "every": "week", "time": "09:00", "weekdays": [1], "month_day": day },
            "rows": [
                { "about": "Greeting", "said": [{ "words": "To the world", "quote": "hello  **world**" }, { "words": "To nobody", "quote": "Goodbye" }], "odd": 2 },
                { "about": "Tone", "said": [{ "words": "Warm", "quote": "" }, { "words": "warm", "quote": "" }], "odd": 0 },
            ],
            "about": "Watches prices", "instructions": "Compare the prices",
            "fields": [{ "label": "Shop", "kind": "line", "required": true, "options": options }],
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
    let wish = if let Some(call) = question.strip_prefix("please ") {
        let (tool, arguments) = call.split_once(' ').unwrap();

        Some((tool, serde_json::from_str(arguments).unwrap()))
    } else if question.contains("make a page") {
        Some((
            "create_artifact",
            json!({ "kind": "page", "title": "Cups", "content": "<h1>Cups</h1>" }),
        ))
    } else if question.contains("make a long page") {
        Some((
            "create_artifact",
            json!({ "kind": "page", "title": "Cups", "content": "<h1>Cups</h1>".repeat(20) }),
        ))
    } else if question.contains("show a card") {
        let soup = json!({
            "title": "Borscht", "portions": 4, "minutes": 90, "ingredients": [{ "name": "Beet", "amount": 300, "unit": "g" }],
            "steps": [{ "text": "Boil it" }],
        });
        Some(("show_card", json!({ "card": "recipe", "data": soup.to_string() })))
    } else if question.contains("compose a jingle") {
        Some((
            "make_music",
            json!({ "title": "Jingle", "description": "Happy piano, ten seconds" }),
        ))
    } else if question.contains("make a video in veo") {
        Some((
            "make_video",
            json!({ "prompt": "A cat runs", "seconds": 5, "model": "veo" }),
        ))
    } else if question.contains("make a video") {
        Some(("make_video", json!({ "prompt": "A cat runs", "seconds": 5 })))
    } else if question.contains("count the prices") {
        Some((
            "run_code",
            json!({ "title": "Adds the prices", "code": "print(2 + 3)", "files": null }),
        ))
    } else if question.contains("every morning") {
        Some((
            "plan_loop",
            json!({ "title": "Prices", "prompt": "Tell the price", "only_changes": false, "cadence": { "every": "day", "time": "08:00", "weekdays": [], "month_day": 1 } }),
        ))
    } else if let Some((_, file)) = question.split_once("look into ") {
        Some(("read_file", json!({ "file": file.trim() })))
    } else if let Some((_, address)) = question.split_once("open the page ") {
        Some(("read_page", json!({ "url": address.split_whitespace().next() })))
    } else if let Some((_, artifact)) = question.split_once("make a PDF of ") {
        let calls: Vec<Value> = artifact
            .split(',')
            .map(|artifact| json!({ "artifact": artifact.trim() }))
            .collect();
        Some(("make_pdf", json!(calls)))
    } else if question.contains("record a greeting") {
        Some((
            "make_sound",
            json!({ "title": "Greeting", "text": "Welcome to the shop" }),
        ))
    } else {
        None
    };
    if let Some((tool, arguments)) = wish.filter(|_| !after_tool) {
        let several = match arguments {
            Value::Array(several) => several,
            one => vec![one],
        };
        let calls: Vec<Value> = several
            .iter()
            .enumerate()
            .map(|(index, arguments)| {
                json!({ "index": index, "id": format!("call_{}", index + 1), "type": "function", "function": { "name": tool, "arguments": arguments.to_string() } })
            })
            .collect();
        let _ = send(
            &mut socket,
            &json!({ "choices": [{ "delta": { "tool_calls": calls } }] }),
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
    let told_to_say_nothing = messages.iter().any(|message| {
        message["content"]
            .as_str()
            .is_some_and(|text| text.contains("say nothing"))
    });
    if after_tool && told_to_say_nothing {
        let _ = send(
            &mut socket,
            &json!({ "choices": [{ "delta": {}, "finish_reason": "stop" }], "usage": usage }),
        )
        .await;
        let _ = socket.write_all(b"data: [DONE]\n\n").await;
        return;
    }
    if question.contains("silent") || model == "silent-model" {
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
    if messages[0]["content"]
        .as_str()
        .is_some_and(|rules| rules.contains("conversation by voice"))
    {
        let _ = send(&mut socket, &delta(" out loud")).await;
    }
    if messages
        .iter()
        .filter_map(|message| message["content"].as_str())
        .any(|text| text.contains(r#""title":"Borscht""#))
    {
        let _ = send(&mut socket, &delta(" knows the soup")).await;
    }
    if pictures > 0 {
        let _ = send(&mut socket, &delta(&format!(" sees {pictures} pictures"))).await;
    }
    if question.contains("<open_artifact") && question.contains(r"<h1>Cups<\/h1>") {
        let _ = send(&mut socket, &delta(" sees the heading")).await;
    }
    if body["reasoning_effort"] == "high" {
        let _ = send(&mut socket, &delta(" with effort")).await;
    }
    if question.contains("Nine thousand words") && body["reasoning_effort"] == "low" {
        let _ = send(&mut socket, &delta(" with few thoughts")).await;
    }
    if question.contains("word by word") {
        for word in 0..WORDS {
            let _ = send(&mut socket, &delta(&format!(" {word}"))).await;
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
    if question.contains("slow") || model == "slow-model" {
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

async fn voice(mut socket: TcpStream, head: &str, mut request: Vec<u8>) {
    let length: usize = head
        .lines()
        .find_map(|line| line.to_lowercase().strip_prefix("content-length: ")?.parse().ok())
        .unwrap();
    while request.len() < head.len() + 4 + length {
        socket.read_buf(&mut request).await.unwrap();
    }
    if String::from_utf8_lossy(&request).contains("deaf-model") {
        let refusal = r#"{"error":{"message":"No ears today"}}"#;
        let length = refusal.len();
        let _ = socket
            .write_all(format!("HTTP/1.1 503 Busy\r\ncontent-type: application/json\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{refusal}").as_bytes())
            .await;
        return;
    }
    let is_muddled = String::from_utf8_lossy(&request).contains("muddled-model");
    let (kind, answer) = if is_muddled {
        ("application/json", r#"{"error":{"message":"Unavailable"}}"#)
    } else if head.contains("/audio/speech") {
        ("audio/mpeg", "sound")
    } else {
        ("application/json", r#"{"text":"Buy bread"}"#)
    };
    let length = answer.len();
    let _ = socket
        .write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{answer}").as_bytes())
        .await;
}

async fn film(mut socket: TcpStream, wants_bytes: bool) {
    if !wants_bytes {
        let ready = json!({ "id": "film-1", "status": "completed", "usage": { "cost": 0.25 } });
        return answer_json(&mut socket, &ready).await;
    }
    let _ = socket
        .write_all(b"HTTP/1.1 200 OK\r\ncontent-type: video/mp4\r\ncontent-length: 4\r\nconnection: close\r\n\r\nfilm")
        .await;
}

async fn send(socket: &mut TcpStream, payload: &Value) -> std::io::Result<()> {
    socket.write_all(format!("data: {payload}\n\n").as_bytes()).await?;
    socket.flush().await
}

pub async fn start_chat(app: &Application, user: &User, text: &str) -> String {
    let client_id: String = format!("client-{text}").chars().take(64).collect();
    let response = app
        .post("/chats")
        .acting_as(user)
        .json(json!({ "client_id": client_id, "content": text }))
        .await;
    let created: Value = response.assert_ok().json();

    created["uid"].as_str().unwrap().to_owned()
}

/// Waits until no answer is being written, then returns the visible branch.
pub async fn settled(app: &Application, user: &User, uid: &str) -> Vec<Value> {
    for _ in 0..1000 {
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
