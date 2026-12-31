use std::time::Duration;

use crate::support::{add_model, connect_model, person, told_about};
use app::actions::{answers, plans, researches};
use app::models::{Seat, User};
use app::support::clock::now_ms;
use laravel::db;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

/// The model of the chat writes, and a cheaper one searches.
async fn prepare(email: &str) -> laravel::Result<(User, i64)> {
    let user = person(email).await;
    connect_model().await;
    let researcher = add_model("researcher", "chat").await;
    db::query!("UPDATE ai_models SET input_pico = 100000, output_pico = 500000, cache_read_pico = 10000 WHERE id = {researcher}")
        .update()
        .await?;
    db::query!("INSERT INTO model_roles (role, model_id) VALUES ('search', {researcher}), ('research', {researcher})")
        .insert()
        .await?;

    Ok((user, researcher))
}

async fn start(app: &Application, user: &User, text: &str, research: Value) -> TestResponse {
    app.post("/chats")
        .acting_as(user)
        .json(json!({
            "client_id": format!("client-{text}"), "content": text, "depth": "research", "research": research,
        }))
        .await
}

async fn started(app: &Application, user: &User, text: &str) -> String {
    let chat: Value = start(
        app,
        user,
        text,
        json!({ "size": "short", "money": "usual", "time": "usual" }),
    )
    .await
    .assert_ok()
    .json();

    chat["uid"].as_str().unwrap().to_owned()
}

/// The last message of the chat as soon as it is as the test needs it.
async fn when(app: &Application, user: &User, uid: &str, ready: impl Fn(&Value) -> bool) -> Value {
    let mut last = Value::Null;
    for _ in 0..600 {
        let page: Value = app
            .get(format!("/c/{uid}/messages"))
            .acting_as(user)
            .json(json!({}))
            .await
            .json();
        last = page["messages"].as_array().unwrap().last().unwrap().clone();
        if last["role"] == "assistant" && ready(&last) {
            return last;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    panic!("it never came to this: {last}");
}

async fn ended(app: &Application, user: &User, uid: &str) -> Value {
    when(app, user, uid, |answer| answer["status"] != "streaming").await
}

/// Who took money for this answer: the origin, the model and who pays.
async fn bills(answer: &Value) -> Vec<(String, String, String)> {
    let id = answer["id"].as_i64().unwrap();

    db::query!(
        "SELECT origin, model_slug, funding FROM usage_calls WHERE message_id = {id} AND kind = 'text' ORDER BY id"
    )
    .select_as()
    .await
    .unwrap()
}

fn row(origin: &str, model: &str, funding: &str) -> (String, String, String) {
    (origin.to_owned(), model.to_owned(), funding.to_owned())
}

fn tools(body: &Value) -> Vec<&str> {
    let names = body["tools"].as_array().into_iter().flatten();
    let mut names: Vec<&str> = names.map(|tool| tool["function"]["name"].as_str().unwrap()).collect();
    names.sort_unstable();

    names
}

#[laravel::test]
async fn one_model_searches_and_the_model_of_the_chat_writes(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;
    let (user_id, workspace_id) = (user.id, Seat::of(&user).await?.workspace_id);
    db::query!("INSERT INTO memories (user_id, workspace_id, text, updated_at) VALUES ({user_id}, {workspace_id}, 'Likes blue kilns', 1)")
        .insert()
        .await?;

    let uid = started(&app, &user, "Compare two kilns").await;
    let answer = ended(&app, &user, &uid).await;

    assert_eq!(answer["status"], "done", "{answer}");
    assert_eq!(answer["content"], "Report by test-model from notes [1]");
    assert_eq!(answer["model_name"], "Test model");
    assert_eq!(answer["sources"].as_array().unwrap().len(), 2);
    assert_eq!(
        answer["research"],
        json!({ "state": "done", "size": "short", "incomplete": false, "part": 1, "parts": null })
    );
    assert_eq!(
        bills(&answer).await,
        [
            row("research", "researcher", "platform_key"),
            row("chat", "test-model", "platform_key")
        ]
    );
    let file = app
        .get(format!("/c/{uid}/messages/{}/download?format=md", answer["id"]))
        .acting_as(&user)
        .await
        .text();
    let sources = answer["sources"].as_array().unwrap();
    let named = |number: usize| file.contains(&format!("<{}>", sources[number]["url"].as_str().unwrap()));
    assert!(file.contains("**Sources**") && named(0) && !named(1), "{file}");
    let outside = db::query!(
        "SELECT count(*) FROM usage_calls WHERE NOT is_research AND kind <> 'embedding' AND origin <> 'house'"
    )
    .scalar::<i64>()
    .await?;
    assert_eq!(outside, Some(0));
    let standing = plans::standing(user.id).await?;
    assert_eq!(standing.spent_nano, standing.settled_nano, "nothing stays promised");

    let told = told_about("Compare two kilns");
    let (search, report) = (&told[0], told.last().unwrap());
    assert_eq!(tools(search), ["keep_finding", "read_file", "read_page", "web_search"]);
    assert!(tools(report).is_empty());
    assert!(
        !search.to_string().contains("blue kilns"),
        "the one who reads strangers knows nothing of the person"
    );
    assert!(report.to_string().contains("blue kilns"));
    Ok(())
}

#[laravel::test]
async fn what_is_found_reaches_the_report_without_notes(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    let uid = started(&app, &user, "Kilns with no notes").await;

    assert_eq!(
        ended(&app, &user, &uid).await["content"],
        "Report by test-model from pages [1]"
    );
    Ok(())
}

#[laravel::test]
async fn the_service_pays_for_two_failures_a_day(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    for (number, payer) in [(1, "failed"), (2, "failed"), (3, "platform_key")] {
        let uid = started(&app, &user, &format!("Find nothing {number}")).await;
        let answer = ended(&app, &user, &uid).await;

        assert_eq!(
            (&answer["status"], &answer["error_code"]),
            (&json!("failed"), &json!("nothing_found"))
        );
        assert_eq!(
            bills(&answer).await,
            [row("research", "researcher", payer)],
            "failure {number}"
        );
    }
    Ok(())
}

#[laravel::test]
async fn a_silent_author_is_replaced_at_our_cost(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    let uid = started(&app, &user, "Kilns by a mute author").await;
    let answer = ended(&app, &user, &uid).await;

    assert_eq!(answer["content"], "Report by researcher from notes [1]");
    assert_eq!(answer["stands_in_for"], "Test model");
    assert_eq!(
        bills(&answer).await,
        [
            row("research", "researcher", "platform_key"),
            row("chat", "test-model", "failed"),
            row("chat", "researcher", "platform_key")
        ]
    );
    Ok(())
}

#[laravel::test]
async fn a_search_goes_on_after_the_provider_breaks(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    let uid = started(&app, &user, "Kilns with a hiccup").await;
    let answer = ended(&app, &user, &uid).await;

    assert_eq!(answer["content"], "Report by test-model from notes [1]", "{answer}");
    assert_eq!(answer["research"]["incomplete"], false);
    assert_eq!(bills(&answer).await.len(), 2, "one line for the whole search");
    Ok(())
}

#[laravel::test]
async fn an_address_made_up_by_the_model_is_not_opened(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    let uid = started(&app, &user, "A made up address").await;
    let answer = ended(&app, &user, &uid).await;
    let steps = answer["steps"].as_array().unwrap();
    let page = steps.iter().find(|step| step["tool"] == "read_page").unwrap();

    assert_eq!(page["status"], "failed", "{page}");
    assert!(page["detail"]["output"].as_str().unwrap().contains("Only addresses"));
    Ok(())
}

#[laravel::test]
async fn a_person_can_have_the_report_now_and_go_on_later(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;
    let uid = started(&app, &user, "Kilns that stall").await;
    let answer = when(&app, &user, &uid, |answer| answer["research"]["part"] == 1).await;

    let standing = plans::standing(user.id).await?;
    assert!(
        standing.spent_nano > standing.settled_nano + 100_000_000,
        "the rest is promised"
    );
    let other = start(&app, &user, "Another one", json!({ "size": "short" })).await;
    other.assert_status(409);
    app.post(format!("/c/{uid}/queue"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-in-line", "content": "One more", "depth": "research" }))
        .await
        .assert_status(409);

    app.post(format!("/c/{uid}/messages/{}/report", answer["id"]))
        .acting_as(&user)
        .await
        .assert_no_content();
    let answer = ended(&app, &user, &uid).await;
    assert_eq!(answer["content"], "Report by test-model from notes [1]", "{answer}");
    assert_eq!(
        (&answer["status"], &answer["research"]["incomplete"]),
        (&json!("done"), &json!(true))
    );

    let again = json!({ "client_id": "client-again", "research": { "size": "short" }, "continues": answer["id"] });
    for _ in 0..2 {
        app.post(format!("/c/{uid}/messages/{}/answers", answer["id"]))
            .acting_as(&user)
            .json(again.clone())
            .await
            .assert_no_content();
    }
    let whole = ended(&app, &user, &uid).await;
    assert_ne!(whole["id"], answer["id"]);
    assert_eq!(whole["research"]["incomplete"], false);
    assert_eq!(
        whole["versions"].as_array().unwrap().len(),
        2,
        "pressed twice, begun once"
    );
    assert!(
        told_about("Kilns that stall")
            .iter()
            .any(|body| body.to_string().contains("was interrupted")),
        "it knows what was found before"
    );
    Ok(())
}

#[laravel::test]
async fn the_window_tells_the_price_and_the_server_keeps_to_it(app: Application) -> laravel::Result<()> {
    let (user, researcher) = prepare("ann@example.com").await?;
    let offer = async |query: &str| -> Value {
        app.get(format!("/research/offer?{query}"))
            .acting_as(&user)
            .await
            .assert_ok()
            .json()
    };

    let short = offer("letters=20").await;
    assert_eq!(
        (&short["size"], &short["model_id"]),
        (&json!("short"), &json!(researcher))
    );
    let sizes = short["sizes"].as_array().unwrap();
    assert!(
        sizes[0]["refusal"].is_null() && sizes[2]["refusal"].is_string(),
        "{short}"
    );
    let shares: Vec<i64> = serde_json::from_value(sizes[0]["shares"].clone())?;
    assert!(shares.is_sorted() && shares[2] <= 1000, "{shares:?}");
    let long = offer("letters=100000").await;
    assert!(long["sizes"][0]["shares"][0].as_i64() > Some(shares[0]));

    start(
        &app,
        &user,
        "Kilns for less",
        json!({ "size": "short", "share": shares[0] / 2 }),
    )
    .await
    .assert_status(409);
    start(&app, &user, "Kilns in detail", json!({ "size": "detailed" }))
        .await
        .assert_status(402);

    let plan = json!({ "parts": ["Cost?", "Size?", "Power?", "Colour?"], "assumptions": ["For a flat"] });
    let wish = json!({ "size": "short", "money": "less", "share": shares[0], "plan": plan });
    let chat: Value = start(&app, &user, "Kilns by a plan", wish).await.assert_ok().json();
    let answer = ended(&app, &user, chat["uid"].as_str().unwrap()).await;
    assert_eq!(answer["research"]["parts"], 3);
    let id = answer["id"].as_i64().unwrap();
    let most = db::query!("SELECT most_nano FROM researches WHERE answer_id = {id}")
        .scalar::<i64>()
        .await?
        .unwrap();
    assert!(most <= plans::standing(user.id).await?.inside_nano * shares[0] / 1000);
    for body in told_about("Kilns by a plan") {
        let rules = body["messages"][0]["content"].as_str().unwrap();
        assert!(rules.contains("3. Power?") && !rules.contains("Colour?") && rules.contains("For a flat"));
    }
    Ok(())
}

#[laravel::test]
async fn a_question_is_split_before_the_start(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    let plan: Value = app
        .post("/research/plan")
        .acting_as(&user)
        .json(json!({ "content": "Which kiln?" }))
        .await
        .assert_ok()
        .json();

    assert_eq!(
        plan,
        json!({ "parts": ["What do kilns cost?"], "assumptions": ["In Poland"] })
    );
    Ok(())
}

/// Puts a finished research back to the moment when the server went down.
async fn cut(answer: &Value, state: &str, attempt: i64) -> laravel::Result<i64> {
    let (id, before) = (answer["id"].as_i64().unwrap(), now_ms() - 60_000);
    let origin = if state == "searching" { "research" } else { "chat" };
    db::query!("DELETE FROM message_search WHERE message_id = {id}")
        .delete()
        .await?;
    db::query!("UPDATE messages SET status = 'streaming', content = 'Half of', finished_at = NULL, created_at = {before} WHERE id = {id}")
        .update()
        .await?;
    db::query!("UPDATE researches SET state = {state}, attempt = {attempt}, finished_at = NULL WHERE answer_id = {id}")
        .update()
        .await?;
    // What was paid stays forever, so the unfinished call stands beside the old ones.
    let call = db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, chat_id, origin, funding, kind, provider_kind, provider_name,
           model_slug, model_name, status, hold_nano, raw_usage, created_at, markup_permille, is_research)
         SELECT workspace_id, user_id, chat_id, origin, funding, kind, provider_kind, provider_name,
           model_slug, model_name, 'sent', hold_nano, raw_usage, created_at, markup_permille, is_research
         FROM usage_calls WHERE message_id = {id} AND origin = {origin} RETURNING id"
    )
    .insert_returning_id()
    .await?;
    db::query!("UPDATE usage_calls SET message_id = NULL WHERE message_id = {id} AND origin IN ({origin}, 'chat')")
        .update()
        .await?;
    db::query!("UPDATE usage_calls SET message_id = {id} WHERE id = {call}")
        .update()
        .await?;
    if state == "searching" {
        db::query!("UPDATE messages SET content = '' WHERE id = {id}")
            .update()
            .await?;
    }

    Ok(id)
}

#[laravel::test]
async fn a_restart_does_not_lose_the_work(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    let uid = started(&app, &user, "Kilns cut in the report").await;
    cut(&ended(&app, &user, &uid).await, "writing", 1).await?;
    answers::recover(app.resolve().await).await?;
    let answer = ended(&app, &user, &uid).await;
    assert_eq!(answer["content"], "Report by test-model from notes [1]", "{answer}");
    assert_eq!(
        bills(&answer).await[1..],
        [
            row("chat", "test-model", "failed"),
            row("chat", "test-model", "platform_key")
        ]
    );

    let uid = started(&app, &user, "Kilns cut in the search").await;
    let id = cut(&ended(&app, &user, &uid).await, "searching", 1).await?;
    answers::recover(app.resolve().await).await?;
    let answer = ended(&app, &user, &uid).await;
    assert_eq!(answer["content"], "Report by test-model from notes [1]", "{answer}");
    let requests = db::query!(
        "SELECT json_array_length(raw_usage::json) FROM usage_calls WHERE message_id = {id} AND origin = 'research'"
    )
    .scalar::<i64>()
    .await?;
    assert!(
        requests > Some(4),
        "what was asked before the restart is counted too: {requests:?}"
    );
    Ok(())
}

#[laravel::test]
async fn a_research_is_finished_by_models_closed_on_the_way(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;

    for state in ["searching", "writing"] {
        db::query!("UPDATE ai_models SET featured = true").update().await?;
        let uid = started(&app, &user, &format!("Kilns closed while {state}")).await;
        cut(&ended(&app, &user, &uid).await, state, 1).await?;
        db::query!("UPDATE ai_models SET featured = false").update().await?;

        answers::recover(app.resolve().await).await?;

        let answer = ended(&app, &user, &uid).await;
        assert_eq!(answer["content"], "Report by test-model from notes [1]", "{answer}");
    }
    Ok(())
}

#[laravel::test]
async fn a_research_gives_up_after_three_restarts_and_tells(app: Application) -> laravel::Result<()> {
    let (user, _) = prepare("ann@example.com").await?;
    let uid = started(&app, &user, "Kilns cut again").await;
    let id = cut(&ended(&app, &user, &uid).await, "writing", researches::MOST_ATTEMPTS).await?;

    answers::recover(app.resolve().await).await?;

    let answer = ended(&app, &user, &uid).await;
    assert_eq!(answer["status"], "interrupted");
    assert_eq!(answer["research"]["state"], "failed");
    let payers = db::query!("SELECT DISTINCT funding FROM usage_calls WHERE message_id = {id}")
        .select_as::<String>()
        .await?;
    assert_eq!(payers, ["failed"]);
    let user_id = user.id;
    let titles = db::query!("SELECT title FROM notices WHERE user_id = {user_id}")
        .select_as::<String>()
        .await?;
    assert_eq!(titles, ["The research has failed"]);
    Ok(())
}
