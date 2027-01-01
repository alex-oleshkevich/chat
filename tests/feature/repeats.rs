use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};

use app::actions::chats::{self, Shelf};
use app::actions::memory::{self, Memory};
use app::actions::{loops, notices, upkeep};
use app::models::{Seat, User};
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::support::{self, add_model, connect_model, person, settled, start_chat};

async fn plan(app: &Application, user: &User, prompt: &str, only_changes: bool) -> String {
    let made: Value = app
        .post("/loops")
        .acting_as(user)
        .json(json!({
            "title": "Prices", "prompt": prompt, "web": false, "timezone": "Europe/Warsaw", "only_changes": only_changes,
            "cadence": { "every": "day", "time": "09:00", "weekdays": [], "month_day": 1 },
            "on": true,
        }))
        .await
        .assert_ok()
        .json();

    made["uid"].as_str().unwrap().to_owned()
}

async fn run_due(uid: &str) {
    db::query!("UPDATE loops SET next_at = 1 + (SELECT count(*) FROM loop_runs) WHERE uid = {uid}")
        .update()
        .await
        .unwrap();
    loops::tick().await.unwrap();
    finished(uid).await;
}

/// Waits until no run of the task works and every ended one is closed.
async fn finished(uid: &str) {
    for _ in 0..500 {
        loops::tick().await.unwrap();
        if !runs(uid).await.contains(&"running".to_owned()) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }

    panic!("the run never ended");
}

async fn run_now(app: &Application, user: &User, uid: &str) -> String {
    let started: Value = app
        .post(format!("/loops/{uid}/runs"))
        .acting_as(user)
        .json(json!({ "rehearsal": false }))
        .await
        .assert_ok()
        .json();

    started["chat"].as_str().unwrap().to_owned()
}

/// The chats in the menu, the newest first, and which of them are news.
async fn menu(user: &User) -> Vec<(String, bool)> {
    let seat = Seat::of(user).await.unwrap();
    let news = notices::news(user.id).await.unwrap();

    chats::list(user, &seat, Shelf::Open)
        .await
        .unwrap()
        .into_iter()
        .map(|chat| {
            let is_new = news.contains(&format!("/c/{}", chat.uid));

            (chat.uid, is_new)
        })
        .collect()
}

async fn settled_answer() {
    for _ in 0..500 {
        let working = db::query!("SELECT count(*) FROM messages WHERE status = 'streaming'")
            .scalar::<i64>()
            .await
            .unwrap();
        if working == Some(0) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }

    panic!("the answer never ended");
}

/// The chats of the runs, the oldest first.
async fn results(uid: &str) -> Vec<String> {
    db::query!(
        "SELECT c.uid FROM loop_runs r JOIN loops l ON l.id = r.loop_id JOIN chats c ON c.id = r.chat_id
         WHERE l.uid = {uid} AND c.kind = 'chat' ORDER BY r.id"
    )
    .select_as::<String>()
    .await
    .unwrap()
}

async fn runs(uid: &str) -> Vec<String> {
    db::query!("SELECT r.status FROM loop_runs r JOIN loops l ON l.id = r.loop_id WHERE l.uid = {uid} ORDER BY r.id")
        .select_as::<String>()
        .await
        .unwrap()
}

async fn told(user: &User) -> Vec<(String, bool)> {
    let user_id = user.id;

    db::query!("SELECT title, needs FROM notices WHERE user_id = {user_id} ORDER BY id")
        .select()
        .await
        .unwrap()
        .iter()
        .map(|row| (row.try_get("title").unwrap(), row.try_get("needs").unwrap()))
        .collect()
}

#[laravel::test]
async fn a_loop_reports_news_and_keeps_silent_without_changes(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "watch the price", true).await;

    loops::tick().await.unwrap();
    assert!(runs(&uid).await.is_empty(), "it must wait for its time");

    run_due(&uid).await;
    run_due(&uid).await;

    assert_eq!(runs(&uid).await, ["done", "same"]);
    assert_eq!(told(&user).await, [("Prices".to_owned(), false)]);
    app.get(format!("/loops/{uid}")).acting_as(&user).await.assert_ok();
    app.get(format!("/loops/{uid}/edit"))
        .acting_as(&user)
        .await
        .assert_redirect_to(format!("/loops/{uid}"));
    let stranger = person("bob@example.com").await;
    app.get(format!("/loops/{uid}"))
        .acting_as(&stranger)
        .await
        .assert_not_found();
}

#[laravel::test]
async fn two_failures_in_a_row_stop_a_loop(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "say nothing and look into prices", false).await;

    run_due(&uid).await;
    run_due(&uid).await;

    assert_eq!(runs(&uid).await, ["failed", "failed"]);
    let state = db::query!("SELECT state FROM loops WHERE uid = {uid}")
        .scalar::<String>()
        .await
        .unwrap();
    assert_eq!(state.as_deref(), Some("stopped"));
    assert!(told(&user).await.last().unwrap().1, "a stopped loop needs a decision");
}

#[laravel::test]
async fn a_run_that_only_looked_around_and_wrote_nothing_is_a_failure(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "say nothing and look into prices", false).await;

    run_due(&uid).await;

    assert_eq!(runs(&uid).await, ["failed"]);
    let reason = db::query!("SELECT reason FROM loop_runs")
        .scalar::<String>()
        .await
        .unwrap();
    assert_eq!(reason.as_deref(), Some("The model returned nothing."));
}

#[laravel::test]
async fn a_run_whose_tools_had_no_money_says_so(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("song-model", "music").await;
    db::query!("UPDATE ai_models SET unit_nano = 400000000 WHERE slug = 'song-model'")
        .update()
        .await?;
    let uid = plan(&app, &user, "say nothing and compose a jingle", false).await;

    run_due(&uid).await;

    let reason = db::query!("SELECT reason FROM loop_runs").scalar::<String>().await?;
    assert_eq!(
        reason.as_deref(),
        Some("This costs more than what is left of your limit.")
    );

    Ok(())
}

#[laravel::test]
async fn a_run_with_money_for_a_shorter_video_says_so(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("film-model", "video").await;
    db::query!("UPDATE ai_models SET unit_nano = 1000000000 WHERE slug = 'film-model'")
        .update()
        .await?;
    db::query!("UPDATE platform SET trial_nano = 9900000000")
        .update()
        .await?;
    let uid = plan(&app, &user, "say nothing and make a video", false).await;

    run_due(&uid).await;

    let reason = db::query!("SELECT reason FROM loop_runs").scalar::<String>().await?;
    assert_eq!(
        reason.as_deref(),
        Some("What is left of your limit is enough for a video of 4 seconds.")
    );

    Ok(())
}

#[laravel::test]
async fn a_run_leaves_money_for_its_own_searches(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "slow", false).await;
    db::query!("UPDATE ai_models SET output_pico = 10000000")
        .update()
        .await?;
    db::query!("UPDATE platform SET trial_nano = 200000000")
        .update()
        .await?;
    db::query!("UPDATE markups SET permille = 1000").update().await?;

    db::query!("UPDATE loops SET next_at = 1 WHERE uid = {uid}")
        .update()
        .await?;
    loops::tick().await?;

    let held = db::query!("SELECT hold_nano FROM usage_calls WHERE kind = 'loop'")
        .scalar::<i64>()
        .await?
        .unwrap();
    assert!(held > 0 && held <= 200_000_000 / 3, "{held}");

    Ok(())
}

#[laravel::test]
async fn a_run_does_not_plan_its_task_again(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price every morning", false).await;

    run_due(&uid).await;

    let planned = db::query!("SELECT count(*) FROM loops").scalar::<i64>().await?;
    assert_eq!(planned, Some(1));

    Ok(())
}

#[laravel::test]
async fn a_run_that_made_a_page_and_wrote_nothing_is_done(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "say nothing and make a page", false).await;

    run_due(&uid).await;

    assert_eq!(runs(&uid).await, ["done"]);
}

#[laravel::test]
async fn the_reason_of_a_failure_is_in_the_language_of_the_person(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    plan(&app, &user, "say nothing and look into prices", false).await;
    db::query!("UPDATE loops SET next_at = 1").update().await?;
    loops::tick().await?;
    settled_answer().await;
    db::query!("UPDATE users SET locale = 'ru'").update().await?;

    loops::tick().await?;

    let reason = db::query!("SELECT reason FROM loop_runs").scalar::<String>().await?;
    assert_eq!(reason.as_deref(), Some("Модель ничего не ответила."));

    Ok(())
}

#[laravel::test]
async fn a_result_is_a_new_unread_chat_and_only_the_newest_stays_in_the_list(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;

    run_due(&uid).await;
    let first = results(&uid).await.remove(0);
    assert_eq!(menu(&user).await, [(first.clone(), true)]);
    app.get(format!("/c/{first}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .component("Chat/Show")
        .equals("chat.title", "Prices")
        .equals("chat.task", uid.as_str())
        .equals("page.messages.1.content", "Hello world after 1 turns");

    run_due(&uid).await;
    let second = results(&uid).await.remove(1);
    assert_eq!(menu(&user).await, [(second.clone(), true)]);
    assert_eq!(told(&user).await.len(), 1, "the bell also shows only the newest one");
    app.get(format!("/loops/{uid}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .component("Loops/Edit")
        .equals("runs.0.chat", second.as_str())
        .equals("runs.0.gist", "Hello world after 1 turns")
        .equals("runs.1.chat", first.as_str());

    Ok(())
}

#[laravel::test]
async fn a_result_the_person_made_their_own_stays_in_the_list(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;
    for _ in 0..3 {
        run_due(&uid).await;
        let newest = results(&uid).await.pop().unwrap();
        let count = results(&uid).await.len();
        if count == 1 {
            app.post(format!("/c/{newest}/messages"))
                .acting_as(&user)
                .json(json!({ "client_id": "client-more", "content": "And in euros?" }))
                .await
                .assert_successful();
            settled(&app, &user, &newest).await;
        }
        if count == 2 {
            app.patch(format!("/c/{newest}"))
                .acting_as(&user)
                .json(json!({ "pinned": true }))
                .await
                .assert_no_content();
        }
    }

    assert_eq!(menu(&user).await.len(), 3);
    run_due(&uid).await;
    assert_eq!(menu(&user).await.len(), 3);

    Ok(())
}

#[laravel::test]
async fn a_run_without_a_result_leaves_no_chat(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let watching = plan(&app, &user, "watch the price", true).await;
    run_due(&watching).await;
    let known = menu(&user).await;

    run_due(&watching).await;
    assert_eq!(runs(&watching).await, ["done", "same"]);
    assert_eq!(menu(&user).await, known);

    db::query!("UPDATE loops SET prompt = 'broken'").update().await?;
    run_due(&watching).await;
    assert_eq!(menu(&user).await, known);
    let link = db::query!("SELECT link FROM notices ORDER BY id DESC LIMIT 1")
        .scalar::<String>()
        .await?;
    assert_eq!(link, Some(format!("/loops/{watching}?tab=history")));
    app.get(format!("/loops/{watching}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("runs.0.status", "failed")
        .equals("runs.0.chat", Value::Null)
        .equals("runs.1.chat", Value::Null);

    Ok(())
}

#[laravel::test]
async fn a_run_by_hand_brings_the_whole_result_even_without_changes(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "watch the price", true).await;
    run_due(&uid).await;

    let chat = run_now(&app, &user, &uid).await;
    let messages = settled(&app, &user, &chat).await;
    finished(&uid).await;

    assert_eq!(messages[1]["content"], "Hello world after 1 turns");
    assert_eq!(runs(&uid).await, ["done", "done"]);
}

#[laravel::test]
async fn a_run_stopped_by_hand_does_not_count_as_a_failure(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "slow", false).await;

    for _ in 0..2 {
        let chat = run_now(&app, &user, &uid).await;
        app.delete(format!("/c/{chat}/answer"))
            .acting_as(&user)
            .await
            .assert_successful();
        settled(&app, &user, &chat).await;
        finished(&uid).await;
    }

    assert_eq!(runs(&uid).await, ["failed", "failed"]);
    let state = db::query!("SELECT state FROM loops").scalar::<String>().await?;
    assert_eq!(state.as_deref(), Some("on"));
    assert!(told(&user).await.is_empty());

    Ok(())
}

#[laravel::test]
async fn a_run_that_needs_a_decision_shows_its_chat_at_once(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, r#"please remember {"text":"Has a cat"}"#, false).await;
    db::query!("UPDATE chats SET strange = true").update().await?;
    db::query!("UPDATE loops SET next_at = 1").update().await?;
    loops::tick().await?;

    let mut waiting = Vec::new();
    for _ in 0..500 {
        waiting = notices::news(user.id).await?;
        if !waiting.is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let chat = menu(&user).await.remove(0).0;
    let answer_id = db::query!("SELECT message_id FROM loop_runs")
        .scalar::<i64>()
        .await?
        .unwrap();
    assert_eq!(waiting, [format!("/c/{chat}?at={answer_id}")]);

    app.put(format!("/c/{chat}/messages/{answer_id}/steps/call_1"))
        .acting_as(&user)
        .json(json!({ "allowed": true }))
        .await
        .assert_successful();
    finished(&uid).await;

    assert_eq!(runs(&uid).await, ["done"]);
    let seat = Seat::of(&user).await?;
    assert_eq!(Memory::of(&user, &seat).await?.text, "Has a cat");
    assert_eq!(menu(&user).await, [(chat, true)]);

    Ok(())
}

#[laravel::test]
async fn a_shared_result_does_not_tell_the_words_of_the_task(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the secret price", false).await;
    run_due(&uid).await;
    let result = results(&uid).await.remove(0);

    let shared: Value = app
        .put(format!("/c/{result}/link"))
        .acting_as(&user)
        .json(json!({ "mode": "live", "with_files": false, "days": 30 }))
        .await
        .assert_ok()
        .json();
    let page = app
        .get(format!("/t/{}", shared["link"]["token"].as_str().unwrap()))
        .await;

    assert!(page.text().contains("Hello world after 1 turns"));
    assert!(!page.text().contains("secret price"));
    let markdown = app
        .get(format!("/c/{result}/download?format=md"))
        .acting_as(&user)
        .await;
    markdown.assert_ok();
    assert!(!markdown.text().contains("secret price"));
    run_due(&uid).await;
    assert_eq!(menu(&user).await.len(), 2, "a shared result stays in the list");
}

#[laravel::test]
async fn a_fork_of_a_result_goes_on_with_the_words_of_the_task(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the secret price", false).await;
    run_due(&uid).await;
    let result = results(&uid).await.remove(0);
    let messages = settled(&app, &user, &result).await;
    assert!(!messages[0]["content"].as_str().unwrap().contains("secret price"));

    app.post(format!("/c/{result}/messages/{}/forks", messages[1]["id"]))
        .acting_as(&user)
        .json(json!({ "client_id": "client-fork" }))
        .await
        .assert_successful();

    let copied: Vec<(Option<String>, bool)> =
        db::query!("SELECT prompt, from_skill FROM messages WHERE copied_from IS NOT NULL ORDER BY id")
            .select_as()
            .await
            .unwrap();
    assert_eq!(copied, [(Some("tell the secret price".into()), true), (None, false)]);
}

#[laravel::test]
async fn the_next_run_remembers_that_strangers_were_read(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "watch the price", true).await;
    run_due(&uid).await;
    let result = results(&uid).await.remove(0);
    db::query!("UPDATE chats SET heard_strangers = true WHERE uid = {result}")
        .update()
        .await
        .unwrap();

    run_due(&uid).await;
    let heard = db::query!("SELECT heard_strangers FROM chats ORDER BY id DESC LIMIT 1")
        .scalar::<bool>()
        .await
        .unwrap();
    assert_eq!(heard, Some(true));
}

#[laravel::test]
async fn the_results_outlive_their_task(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;
    run_due(&uid).await;
    let result = results(&uid).await.remove(0);
    db::query!("UPDATE loops SET prompt = 'slow', next_at = 5")
        .update()
        .await
        .unwrap();
    loops::tick().await.unwrap();

    app.delete(format!("/loops/{uid}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    finished(&uid).await;

    db::query!("UPDATE loops SET deleted_at = 1").update().await.unwrap();
    upkeep::empty_trash().await.unwrap();
    assert_eq!(menu(&user).await, [(result.clone(), true)]);

    // The database gives the numbers of the erased runs out again.
    let next = plan(&app, &user, "tell the price", false).await;
    run_due(&next).await;
    assert_eq!(runs(&next).await, ["done"]);
    app.get(format!("/c/{result}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("chat.task", Value::Null);
}

#[laravel::test]
async fn a_task_made_in_a_chat_runs_by_the_clock_of_the_person(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let choose = async |timezone: &str| {
        app.put("/timezone")
            .acting_as(&user)
            .json(json!({ "timezone": timezone }))
            .await
    };
    choose("Europe/Nowhere").await.assert_status(422);
    choose("Europe/Warsaw").await.assert_no_content();

    let user = User::find_or_fail(user.id).await?;
    let chat = start_chat(&app, &user, "tell the price every morning").await;
    settled(&app, &user, &chat).await;

    let made = db::query!("SELECT timezone FROM loops").scalar::<String>().await?;
    assert_eq!(made.as_deref(), Some("Europe/Warsaw"));

    Ok(())
}

#[laravel::test]
async fn starting_a_task_that_works_leads_to_its_chat(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "slow", false).await;
    db::query!("UPDATE loops SET next_at = 1").update().await.unwrap();
    loops::tick().await.unwrap();
    assert!(menu(&user).await.is_empty(), "nobody asked to see the work");

    let first = run_now(&app, &user, &uid).await;
    let second = run_now(&app, &user, &uid).await;

    assert_eq!(first, second);
    assert_eq!(runs(&uid).await, ["running"]);
    assert_eq!(menu(&user).await, [(first, false)]);
    app.post(format!("/loops/{uid}/runs"))
        .acting_as(&user)
        .json(json!({ "rehearsal": true }))
        .await
        .assert_status(409);

    // The schedule does not count a run that is already going as a failure.
    db::query!("UPDATE loops SET next_at = 1").update().await.unwrap();
    loops::tick().await.unwrap();
    assert_eq!(runs(&uid).await, ["running"]);
}

#[laravel::test]
async fn a_run_that_cannot_start_says_why(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;
    db::query!("UPDATE loops SET month_limit_nano = 0").update().await?;

    let refused: Value = app
        .post(format!("/loops/{uid}/runs"))
        .acting_as(&user)
        .json(json!({ "rehearsal": false }))
        .await
        .assert_status(409)
        .json();

    assert_eq!(refused["message"], "The monthly limit of this task is used up.");
    assert!(menu(&user).await.is_empty());

    Ok(())
}

#[laravel::test]
async fn news_wait_until_they_are_opened_or_decided(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let good = plan(&app, &user, "watch the price", true).await;
    run_due(&good).await;
    app.put(format!("/loops/{good}/state"))
        .acting_as(&user)
        .json(json!({ "on": false }))
        .await
        .assert_no_content();
    let bad = plan(&app, &user, "say nothing and look into prices", false).await;
    run_due(&bad).await;
    run_due(&bad).await;
    let waiting = async || {
        let list: Value = app.get("/notices").acting_as(&user).await.assert_ok().json();
        let items = list["items"].as_array().unwrap().clone();

        items
            .into_iter()
            .filter(|item| item["needs"] == true || item["is_new"] == true)
            .map(|item| item["link"].as_str().unwrap().split('?').next().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let (good, bad) = (format!("/c/{}", results(&good).await[0]), format!("/loops/{bad}"));
    assert_eq!(waiting().await.first(), Some(&bad), "a decision comes first");
    assert!(waiting().await.contains(&good));

    app.put(format!("/notices?about={good}"))
        .acting_as(&user)
        .await
        .assert_no_content();
    assert!(!waiting().await.contains(&good));

    app.put("/notices").acting_as(&user).await.assert_no_content();
    assert_eq!(
        waiting().await,
        std::slice::from_ref(&bad),
        "a decision waits even when it is read"
    );

    app.delete(&bad).acting_as(&user).await.assert_no_content();
    assert!(waiting().await.is_empty());
}

#[laravel::test]
async fn words_become_a_plan(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;

    let draft: Value = app
        .post("/loops/draft")
        .acting_as(&user)
        .json(json!({ "text": "every monday at nine tell me the price" }))
        .await
        .assert_ok()
        .json();

    assert_eq!(draft["cadence"]["every"], "week");
    assert_eq!(draft["title"], "Price watch");
}

#[laravel::test]
async fn a_skill_saved_as_it_was_makes_no_version(app: Application) {
    let user = person("ann@example.com").await;
    let mut skill = json!({ "title": "Letters", "about": "", "instructions": "Write briefly", "fields": [] });
    let made: Value = app
        .post("/skills")
        .acting_as(&user)
        .json(&skill)
        .await
        .assert_ok()
        .json();
    let page = format!("/skills/{}", made["uid"].as_str().unwrap());

    for (instructions, number) in [("Write briefly", 1), ("Write at length", 2)] {
        skill["instructions"] = json!(instructions);
        app.put(&page).acting_as(&user).json(&skill).await.assert_ok();
        let list = app.get("/skills/list").acting_as(&user).await.assert_ok().json();
        assert_eq!(list[0]["number"], number, "{instructions}");
    }
}

#[laravel::test]
async fn a_skill_guides_the_answer_and_stays_out_of_the_question(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let made: Value = app
        .post("/skills")
        .acting_as(&user)
        .json(json!({ "title": "Page maker", "about": "", "instructions": "make a page", "fields": [] }))
        .await
        .assert_ok()
        .json();

    let created: Value = app
        .post("/chats")
        .acting_as(&user)
        .json(json!({ "client_id": "client-skill", "content": "about cups", "skill": made["uid"] }))
        .await
        .assert_ok()
        .json();
    let messages = settled(&app, &user, created["uid"].as_str().unwrap()).await;

    assert_eq!(messages[0]["content"], "about cups");
    assert_eq!(messages[0]["skill"], "Page maker");
    assert_eq!(messages[1]["artifacts"][0]["title"], "Cups");

    let stranger = person("bob@example.com").await;
    app.get(format!("/skills/{}", made["uid"].as_str().unwrap()))
        .acting_as(&stranger)
        .await
        .assert_not_found();
}

#[laravel::test]
async fn memory_reaches_new_chats_until_it_is_turned_off(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    app.put("/settings/memory")
        .acting_as(&user)
        .json(json!({ "text": "Lives in Gdansk\nPrices in euros", "instructions": "", "updated_at": 0 }))
        .await
        .assert_ok();

    let uid = start_chat(&app, &user, "what do you know").await;
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(messages[1]["content"], "Hello knows euros world after 1 turns");

    app.put("/settings/memory/on")
        .acting_as(&user)
        .json(json!({ "on": false }))
        .await
        .assert_no_content();
    let uid = start_chat(&app, &user, "what do you know now").await;
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(messages[1]["content"], "Hello world after 1 turns");

    app.put("/settings/memory")
        .acting_as(&user)
        .json(json!({ "text": "", "instructions": "Prices in euros", "updated_at": known(&user).await }))
        .await
        .assert_ok();
    let uid = start_chat(&app, &user, "how do you answer").await;
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(messages[1]["content"], "Hello knows euros world after 1 turns");
}

#[laravel::test]
async fn a_temporary_chat_follows_the_instructions_and_knows_nothing(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    for (text, instructions, answer) in [
        ("Prices in euros", "", "Hello world after 1 turns"),
        ("", "Prices in euros", "Hello knows euros world after 1 turns"),
    ] {
        app.put("/settings/memory")
            .acting_as(&user)
            .json(json!({ "text": text, "instructions": instructions, "updated_at": known(&user).await }))
            .await
            .assert_ok();
        let chat: Value = app
            .post("/chats")
            .acting_as(&user)
            .json(json!({ "client_id": format!("client-{answer}"), "content": "what do you know", "temporary": true }))
            .await
            .assert_ok()
            .json();
        let messages = settled(&app, &user, chat["uid"].as_str().unwrap()).await;
        assert_eq!(messages[1]["content"], answer);
    }
}

async fn known(user: &User) -> i64 {
    let seat = Seat::of(user).await.unwrap();

    Memory::of(user, &seat).await.unwrap().updated_at
}

#[laravel::test]
async fn a_line_from_a_chat_is_not_lost_under_an_open_page(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let seat = Seat::of(&user).await?;
    memory::add(&user, &seat, "Has a cat").await?;
    let open_page = known(&user).await;
    memory::add(&user, &seat, "Has a  dog\n").await?;

    app.put("/settings/memory")
        .acting_as(&user)
        .json(json!({ "text": "Has a parrot", "instructions": "", "updated_at": open_page }))
        .await
        .assert_status(409);
    assert_eq!(Memory::of(&user, &seat).await?.text, "Has a cat\nHas a dog");

    memory::add(&user, &seat, "has a cat.").await?;
    assert_eq!(Memory::of(&user, &seat).await?.text, "Has a cat\nHas a dog");

    memory::forget(&user, &seat, "Has a cat").await?;
    assert_eq!(Memory::of(&user, &seat).await?.text, "Has a dog");
    Ok(())
}

#[laravel::test]
async fn a_run_of_a_loop_cannot_order_more_than_it_may_spend(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("film-model", "video").await;
    let uid = plan(&app, &user, "make a video", false).await;
    db::query!("UPDATE ai_models SET unit_nano = 40000000 WHERE slug = 'film-model'")
        .update()
        .await?;

    run_due(&uid).await;

    let ordered = db::query!("SELECT count(*) FROM videos").scalar::<i64>().await?;
    assert_eq!(ordered, Some(0));
    db::query!("UPDATE loops SET run_limit_nano = 1000000000")
        .update()
        .await?;
    db::query!("UPDATE platform SET trial_nano = 5000000000")
        .update()
        .await?;
    run_due(&uid).await;
    let ordered = db::query!("SELECT count(*) FROM videos").scalar::<i64>().await?;
    assert_eq!(ordered, Some(1));
    Ok(())
}

#[laravel::test]
async fn a_chat_becomes_a_draft_of_a_skill(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = start_chat(&app, &user, "Compare the cups").await;
    settled(&app, &user, &uid).await;

    let draft = app
        .post(format!("/c/{uid}/skill"))
        .acting_as(&user)
        .await
        .assert_ok()
        .json();

    assert_eq!(draft["fields"][0]["label"], "Shop");
    assert_eq!(draft["fields"][0]["options"], json!([]));
}

fn field(label: &str, kind: &str, required: bool) -> Value {
    json!({ "label": label, "kind": kind, "required": required, "options": [] })
}

fn letter(fields: &[Value]) -> Value {
    json!({ "title": "Letters", "about": "", "instructions": "write the letter", "fields": fields })
}

async fn letter_skill(app: &Application, user: &User, fields: &[Value]) -> String {
    let made: Value = app
        .post("/skills")
        .acting_as(user)
        .json(letter(fields))
        .await
        .assert_ok()
        .json();

    made["uid"].as_str().unwrap().to_owned()
}

fn task_of(skill: &str, filled: Value, files: Value) -> Value {
    json!({
        "title": "Letters", "prompt": "write the letter", "web": false, "timezone": "Europe/Warsaw", "only_changes": false,
        "cadence": { "every": "day", "time": "09:00", "weekdays": [], "month_day": 1 },
        "on": true, "skill": skill, "filled": filled, "files": files,
    })
}

#[laravel::test]
async fn a_task_of_a_skill_asks_for_its_fields_and_gives_them_to_every_run(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let fields = [
        field("Tone", "line", true),
        field("Sample", "file", true),
        field("Sign", "line", false),
    ];
    let skill = letter_skill(&app, &user, &fields).await;
    let sample: Value = app
        .post("/files")
        .acting_as(&user)
        .attach("file", Attachment::from_data(b"Dear customer".to_vec(), "sample.txt"))
        .await
        .assert_ok()
        .json();
    let sample = sample["uid"].as_str().unwrap();

    let chosen = json!({ "Sample": [sample] });
    for (filled, files) in [
        (json!({}), chosen.clone()),
        (json!({ "Tone": "  " }), chosen.clone()),
        (json!({ "Tone": "warm" }), json!({})),
        (json!({ "Tone": "warm" }), json!({ "Sample": ["nobody's"] })),
    ] {
        app.post("/loops")
            .acting_as(&user)
            .json(task_of(&skill, filled, files))
            .await
            .assert_status(422);
    }
    let made: Value = app
        .post("/loops")
        .acting_as(&user)
        .json(task_of(
            &skill,
            json!({ "Tone": "warm", "Extra": "never asked" }),
            chosen,
        ))
        .await
        .assert_ok()
        .json();
    let uid = made["uid"].as_str().unwrap();
    support::told().await;

    run_due(uid).await;
    run_due(uid).await;

    assert_eq!(runs(uid).await, ["done", "done"]);
    let heard = support::told().await;
    let words = format!("write the letter\\n\\nSample: sample.txt (file {sample})\\nTone: warm");
    assert_eq!(heard.matches(&words).count(), 2, "{heard}");
    assert!(heard.contains("Dear customer"), "{heard}");
    assert!(!heard.contains("never asked"), "{heard}");
    let owned = db::query!("SELECT count(*) FROM files WHERE chat_id IS NOT NULL")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(owned, Some(0), "a run chat must not take the file of the task with it");
    let strange = db::query!("SELECT count(*) FROM chats WHERE kind = 'chat' AND heard_strangers")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(strange, Some(2));
}

#[laravel::test]
async fn a_field_required_later_stops_the_task_until_it_is_filled(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let skill = letter_skill(&app, &user, &[]).await;
    let made: Value = app
        .post("/loops")
        .acting_as(&user)
        .json(task_of(&skill, json!({}), json!({})))
        .await
        .assert_ok()
        .json();
    let uid = made["uid"].as_str().unwrap();
    app.put(format!("/skills/{skill}"))
        .acting_as(&user)
        .json(letter(&[field("Tone", "line", true)]))
        .await
        .assert_ok();

    let refused: Value = app
        .post(format!("/loops/{uid}/runs"))
        .acting_as(&user)
        .json(json!({ "rehearsal": false }))
        .await
        .assert_status(409)
        .json();

    assert_eq!(refused["message"], "Fill in “Tone”.");
    assert!(menu(&user).await.is_empty());
    app.put(format!("/loops/{uid}"))
        .acting_as(&user)
        .json(task_of(&skill, json!({}), json!({})))
        .await
        .assert_status(422);
    app.put(format!("/loops/{uid}"))
        .acting_as(&user)
        .json(task_of(&skill, json!({ "Tone": "warm" }), json!({})))
        .await
        .assert_ok();
    run_due(uid).await;
    assert_eq!(runs(uid).await, ["failed", "done"]);
}

#[laravel::test]
async fn a_file_of_one_field_does_not_answer_for_another(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let skill = letter_skill(&app, &user, &[field("Invoice", "file", true)]).await;
    let invoice: Value = app
        .post("/files")
        .acting_as(&user)
        .attach("file", Attachment::from_data(b"Pay 10".to_vec(), "invoice.txt"))
        .await
        .assert_ok()
        .json();
    let task = task_of(&skill, json!({}), json!({ "Invoice": [invoice["uid"]] }));
    let made: Value = app
        .post("/loops")
        .acting_as(&user)
        .json(task.clone())
        .await
        .assert_ok()
        .json();
    let uid = made["uid"].as_str().unwrap();
    let both = [field("Invoice", "file", true), field("Contract", "file", true)];
    app.put(format!("/skills/{skill}"))
        .acting_as(&user)
        .json(letter(&both))
        .await
        .assert_ok();

    app.put(format!("/loops/{uid}"))
        .acting_as(&user)
        .json(task)
        .await
        .assert_status(422);
    app.put(format!("/skills/{skill}"))
        .acting_as(&user)
        .json(letter(&[
            field("Invoice", "file", true),
            field("Invoice", "line", true),
        ]))
        .await
        .assert_status(422);
}

#[laravel::test]
async fn a_task_can_run_as_soon_as_its_try_has_answered(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;
    let tried: Value = app
        .post(format!("/loops/{uid}/runs"))
        .acting_as(&user)
        .json(json!({ "rehearsal": true }))
        .await
        .assert_ok()
        .json();
    settled(&app, &user, tried["chat"].as_str().unwrap()).await;

    let next = run_now(&app, &user, &uid).await;

    assert_ne!(next, tried["chat"].as_str().unwrap());
}

#[laravel::test]
async fn a_page_that_is_the_same_costs_nothing(app: Application) -> laravel::Result<()> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let site = format!("http://{}/prices", listener.local_addr()?);
    let price = Arc::new(AtomicI64::new(5));
    let shown = price.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let _ = socket.read(&mut [0; 4096]).await;
            let body = format!(
                "<html><body><p>A cup costs {} zloty</p></body></html>",
                shown.load(Ordering::SeqCst)
            );
            let answer = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(answer.as_bytes()).await;
        }
    });
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, &format!("open the page {site} now"), true).await;
    db::query!("UPDATE loops SET web = true").update().await?;

    run_due(&uid).await;
    assert!(support::told().await.contains("A cup costs 5 zloty"));

    run_due(&uid).await;
    assert_eq!(support::told().await, "", "nobody pays a model for the same page");
    assert_eq!(runs(&uid).await, ["done", "same"]);

    // The page is the same, but the course on the card may have moved.
    let card = r#"{"card":{"card":"rates","base":"EUR","quote":"PLN"}}"#;
    db::query!(
        "INSERT INTO message_steps (message_id, call_id, seq, tool, title, status, detail)
         SELECT id, 'card', 90, 'show_card', '', 'done', {card} FROM messages WHERE role = 'assistant'"
    )
    .insert()
    .await?;
    run_due(&uid).await;
    assert_ne!(support::told().await, "", "a model looks at the course again");

    price.store(6, Ordering::SeqCst);
    run_due(&uid).await;
    assert!(support::told().await.contains("A cup costs 6 zloty"));

    Ok(())
}

#[laravel::test]
async fn failures_of_the_provider_do_not_stop_a_loop(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "broken", false).await;

    run_due(&uid).await;
    run_due(&uid).await;

    assert_eq!(runs(&uid).await, ["failed", "failed"]);
    let state = db::query!("SELECT state FROM loops WHERE uid = {uid}")
        .scalar::<String>()
        .await
        .unwrap();
    assert_eq!(state.as_deref(), Some("on"));
}

#[laravel::test]
async fn a_run_with_a_silent_provider_ends(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "silent", false).await;

    run_due(&uid).await;

    assert_eq!(runs(&uid).await, ["failed"]);
}

#[laravel::test]
async fn only_so_many_tasks_run_at_once(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    db::query!("UPDATE platform SET trial_loops = 100, trial_nano = 1000000000000, day_limit_nano = 10000000000000")
        .update()
        .await?;
    for _ in 0..12 {
        plan(&app, &user, "slow", false).await;
    }
    db::query!("UPDATE loops SET next_at = 1").update().await?;
    let started = async || db::query!("SELECT count(*) FROM loop_runs").scalar::<i64>().await;

    loops::tick().await?;
    loops::tick().await?;
    assert_eq!(started().await?, Some(10));

    db::query!("UPDATE loop_runs SET status = 'done' WHERE id = (SELECT min(id) FROM loop_runs)")
        .update()
        .await?;
    loops::tick().await?;
    assert_eq!(started().await?, Some(11));
    Ok(())
}
