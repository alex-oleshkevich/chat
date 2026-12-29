use app::actions::loops;
use app::actions::memory::{self, Memory};
use app::models::{Seat, User};
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{add_model, connect_model, person, settled, start_chat};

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

async fn run_due(app: &Application, user: &User, uid: &str) {
    db::query!("UPDATE loops SET next_at = 1 + (SELECT count(*) FROM loop_runs) WHERE uid = {uid}")
        .update()
        .await
        .unwrap();
    loops::tick().await.unwrap();
    settled(app, user, uid).await;
    loops::tick().await.unwrap();
}

async fn runs(uid: &str) -> Vec<String> {
    db::query!("SELECT r.status FROM loop_runs r JOIN loops l ON l.id = r.loop_id WHERE l.uid = {uid} ORDER BY r.id")
        .select_as::<String>()
        .await
        .unwrap()
}

async fn notices(user: &User) -> Vec<(String, bool)> {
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

    run_due(&app, &user, &uid).await;
    run_due(&app, &user, &uid).await;

    assert_eq!(runs(&uid).await, ["done", "same"]);
    assert_eq!(notices(&user).await, [("Prices".to_owned(), false)]);
    app.get(format!("/loops/{uid}")).acting_as(&user).await.assert_ok();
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
    let uid = plan(&app, &user, "broken", false).await;

    run_due(&app, &user, &uid).await;
    run_due(&app, &user, &uid).await;

    assert_eq!(runs(&uid).await, ["failed", "failed"]);
    let state = db::query!("SELECT state FROM loops WHERE uid = {uid}")
        .scalar::<String>()
        .await
        .unwrap();
    assert_eq!(state.as_deref(), Some("stopped"));
    assert!(
        notices(&user).await.last().unwrap().1,
        "a stopped loop needs a decision"
    );
}

#[laravel::test]
async fn a_run_that_only_looked_around_and_wrote_nothing_is_a_failure(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "say nothing and look into prices", false).await;

    run_due(&app, &user, &uid).await;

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

    run_due(&app, &user, &uid).await;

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

    run_due(&app, &user, &uid).await;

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

    run_due(&app, &user, &uid).await;

    let planned = db::query!("SELECT count(*) FROM loops").scalar::<i64>().await?;
    assert_eq!(planned, Some(1));

    Ok(())
}

#[laravel::test]
async fn a_run_that_made_a_page_and_wrote_nothing_is_done(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "say nothing and make a page", false).await;

    run_due(&app, &user, &uid).await;

    assert_eq!(runs(&uid).await, ["done"]);
}

#[laravel::test]
async fn the_reason_of_a_failure_is_in_the_language_of_the_person(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "say nothing and look into prices", false).await;
    db::query!("UPDATE loops SET next_at = 1").update().await?;
    loops::tick().await?;
    settled(&app, &user, &uid).await;
    db::query!("UPDATE users SET locale = 'ru'").update().await?;

    loops::tick().await?;

    let reason = db::query!("SELECT reason FROM loop_runs").scalar::<String>().await?;
    assert_eq!(reason.as_deref(), Some("Модель ничего не ответила."));

    Ok(())
}

#[laravel::test]
async fn an_old_result_stays_on_the_page_after_many_runs_without_news(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;
    run_due(&app, &user, &uid).await;
    run_due(&app, &user, &uid).await;
    let ids = db::query!("SELECT id FROM loop_runs ORDER BY id")
        .select_as::<i64>()
        .await?;
    db::query!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 70)
         INSERT INTO loop_runs (loop_id, due_at, status, created_at) SELECT (SELECT id FROM loops), 1000 + i, 'same', 1000 + i FROM n"
    )
    .insert()
    .await?;

    for (query, run) in [(String::new(), ids[1]), (format!("?run={}", ids[0]), ids[0])] {
        app.get(format!("/loops/{uid}{query}"))
            .acting_as(&user)
            .await
            .assert_inertia()
            .equals("shown.run", run);
    }

    Ok(())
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
async fn starting_a_loop_that_works_leads_to_its_run(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "slow", false).await;
    let start = async |rehearsal: bool| {
        app.post(format!("/loops/{uid}/runs"))
            .acting_as(&user)
            .json(json!({ "rehearsal": rehearsal }))
            .await
    };

    let first: Value = start(false).await.assert_ok().json();
    let second: Value = start(false).await.assert_ok().json();

    assert_eq!(first["run"], second["run"]);
    assert_eq!(runs(&uid).await, ["running"]);
    start(true).await.assert_status(409);

    // The schedule does not count a run that is already going as a failure.
    db::query!("UPDATE loops SET next_at = 1").update().await.unwrap();
    loops::tick().await.unwrap();
    assert_eq!(runs(&uid).await, ["running"]);
    app.get(format!("/loops/{uid}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("work.status", "streaming")
        .equals("shown", Value::Null);
}

#[laravel::test]
async fn a_task_keeps_its_last_result_on_the_page_when_a_later_run_fails(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let uid = plan(&app, &user, "tell the price", false).await;
    app.get(format!("/loops/{uid}"))
        .acting_as(&user)
        .await
        .assert_inertia()
        .component("Loops/Show")
        .equals("shown", Value::Null);

    run_due(&app, &user, &uid).await;
    run_due(&app, &user, &uid).await;
    db::query!("UPDATE loops SET prompt = 'broken'").update().await?;
    run_due(&app, &user, &uid).await;
    let ids = db::query!("SELECT id FROM loop_runs ORDER BY id")
        .select_as::<i64>()
        .await?;

    let page = app.get(format!("/loops/{uid}")).acting_as(&user).await.assert_inertia();
    page.equals("runs.0.status", "failed")
        .equals("shown.run", ids[1])
        .equals("shown.message.content", "Hello world after 1 turns")
        .equals("is_past", false);
    app.get(format!("/loops/{uid}?run={}", ids[0]))
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("shown.run", ids[0])
        .equals("is_past", true);
    app.get("/loops")
        .acting_as(&user)
        .await
        .assert_inertia()
        .equals("items.0.last", "failed")
        .equals("items.0.gist", "Hello world after 1 turns");

    Ok(())
}

#[laravel::test]
async fn news_wait_until_they_are_opened_or_decided(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    let good = plan(&app, &user, "watch the price", true).await;
    run_due(&app, &user, &good).await;
    app.put(format!("/loops/{good}/state"))
        .acting_as(&user)
        .json(json!({ "on": false }))
        .await
        .assert_no_content();
    let bad = plan(&app, &user, "broken", false).await;
    run_due(&app, &user, &bad).await;
    run_due(&app, &user, &bad).await;
    let waiting = async || {
        let list: Value = app.get("/notices").acting_as(&user).await.assert_ok().json();
        let items = list["items"].as_array().unwrap().clone();

        items
            .into_iter()
            .filter(|item| item["needs"] == true || item["is_new"] == true)
            .map(|item| item["link"].as_str().unwrap().split('?').next().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let (good, bad) = (format!("/loops/{good}"), format!("/loops/{bad}"));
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

    run_due(&app, &user, &uid).await;

    let ordered = db::query!("SELECT count(*) FROM videos").scalar::<i64>().await?;
    assert_eq!(ordered, Some(0));
    db::query!("UPDATE loops SET run_limit_nano = 1000000000")
        .update()
        .await?;
    db::query!("UPDATE platform SET trial_nano = 5000000000")
        .update()
        .await?;
    run_due(&app, &user, &uid).await;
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
