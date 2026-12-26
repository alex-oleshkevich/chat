use app::actions::loops;
use app::models::User;
use laravel::db;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{connect_model, person, settled, start_chat};

async fn plan(app: &Application, user: &User, prompt: &str, only_changes: bool) -> String {
    let made: Value = app
        .post("/loops")
        .acting_as(user)
        .json(json!({
            "title": "Prices", "prompt": prompt, "web": false, "timezone": "Europe/Warsaw", "only_changes": only_changes,
            "cadence": { "every": "day", "time": "09:00", "weekdays": [], "month_day": 1 },
            "run_limit_nano": 100_000_000, "month_limit_nano": 1_000_000_000, "on": true,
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
    assert!(notices(&user).await.last().unwrap().1, "a stopped loop needs a decision");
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
    app.post("/settings/memory")
        .acting_as(&user)
        .json(json!({ "text": "Prices in euros" }))
        .await
        .assert_no_content();

    let uid = start_chat(&app, &user, "what do you know").await;
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(messages[1]["content"], "Hello knows euros world after 1 turns");

    app.put("/settings/memory")
        .acting_as(&user)
        .json(json!({ "on": false }))
        .await
        .assert_no_content();
    let uid = start_chat(&app, &user, "what do you know now").await;
    let messages = settled(&app, &user, &uid).await;
    assert_eq!(messages[1]["content"], "Hello world after 1 turns");
}

#[laravel::test]
async fn a_member_asks_for_a_larger_limit_and_the_owner_decides(app: Application) {
    let (owner, member) = (person("ann@example.com").await, person("bob@example.com").await);
    let (owner_id, member_id) = (owner.id, member.id);
    let workspace_id = db::query!("SELECT workspace_id FROM members WHERE user_id = {owner_id}")
        .scalar::<i64>()
        .await
        .unwrap()
        .unwrap();
    db::query!(
        "INSERT INTO members (workspace_id, user_id, role, month_limit_nano, created_at) VALUES ({workspace_id}, {member_id}, 'member', 1000000000, 1)"
    )
    .insert()
    .await
    .unwrap();
    db::query!("UPDATE users SET workspace_id = {workspace_id} WHERE id = {member_id}")
        .update()
        .await
        .unwrap();
    let member = User::find_or_fail(member_id).await.unwrap();

    app.post("/limit-requests")
        .acting_as(&member)
        .json(json!({ "limit_nano": 20_000_000_000_i64, "note": "a big report" }))
        .await
        .assert_no_content();
    let id = db::query!("SELECT id FROM limit_requests")
        .scalar::<i64>()
        .await
        .unwrap()
        .unwrap();
    app.put(format!("/limit-requests/{id}"))
        .acting_as(&member)
        .json(json!({ "granted": true }))
        .await
        .assert_not_found();
    app.put(format!("/limit-requests/{id}"))
        .acting_as(&owner)
        .json(json!({ "granted": true }))
        .await
        .assert_no_content();

    let limit = db::query!("SELECT month_limit_nano FROM members WHERE user_id = {member_id} AND workspace_id = {workspace_id}")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(limit, Some(20_000_000_000));
    assert_eq!(notices(&member).await.len(), 1);
}
