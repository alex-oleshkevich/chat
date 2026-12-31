use app::actions::{admins, budgets, charges, reports};
use app::models::{AiModel, Job};
use app::support::clock::now_ms;
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use laravel::db;
use laravel::http::client::Attachment;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{PICTURE, add_model, admin_id, connect_model, free_model, person};

async fn hired() -> Value {
    admins::invite("rita@example.com", "Rita").await.unwrap();
    db::query!("UPDATE admins SET password = 'x', version = 2")
        .update()
        .await
        .unwrap();

    json!({ "admin": [admin_id().await, 2, i64::MAX] })
}

#[laravel::test]
async fn an_admin_tries_a_model_at_every_work(app: Application) -> laravel::Result<()> {
    let session = hired().await;
    let talker = connect_model().await;
    let (listener, speaker) = (
        add_model("listener", "transcription").await,
        add_model("speaker", "speech").await,
    );
    let (painter, filmer) = (add_model("painter", "image").await, add_model("filmer", "video").await);
    let (composer, sense) = (
        add_model("composer", "music").await,
        add_model("sense", "embedding").await,
    );
    let before = budgets::left_today().await?;
    let give = async |id: i64, role: &str, text: &str, lines: &str, file: Option<Attachment>| -> Value {
        let mut request = app
            .post(format!("/admin/models/{id}/trials"))
            .with_session(session.clone())
            .form([("role", role), ("text", text), ("lines", lines)]);
        if let Some(file) = file {
            request = request.attach("file", file);
        }
        request.await.assert_ok().json()
    };
    let picture = || Attachment::from_data(BASE64_STANDARD.decode(PICTURE).unwrap(), "cup.gif");

    let heard = give(
        listener,
        "transcription",
        "",
        "",
        Some(Attachment::fake("voice.webm", 300)),
    )
    .await;
    assert_eq!(heard["result"], json!({ "kind": "text", "data": "Buy bread" }));
    assert_eq!(heard["cost_nano"], 2_000_000);
    let mut spent = 2_000_000;
    for (id, role, text, file, kind, cost) in [
        (talker, "chat", "Hello", None, "text", 150_000),
        (talker, "search", "kilns", None, "pages", 7_000_000),
        (painter, "image", "A cup", None, "picture", 40_000_000),
        (
            painter,
            "image_edit",
            "Paint it",
            Some(picture()),
            "picture",
            40_000_000,
        ),
        (filmer, "video", "A cat runs", None, "film", 250_000_000),
        (speaker, "speech", "Good day", None, "sound", 8_000),
        (composer, "music", "Happy piano", None, "sound", 100_000_000),
    ] {
        let trial = give(id, role, text, "", file).await;
        assert_eq!(trial["result"]["kind"], kind, "{role}: {trial}");
        assert_eq!(trial["cost_nano"], cost, "{role}");
        assert_eq!(trial["refusal"], Value::Null, "{role}");
        spent += cost;
    }
    let near = give(
        sense,
        "embedding",
        "the price",
        "a cat sleeps\n\na discount for you",
        None,
    )
    .await;
    assert_eq!(near["result"]["data"][0]["text"], "a discount for you");
    spent += near["cost_nano"].as_i64().unwrap();

    assert_eq!(before - budgets::left_today().await?, spent);
    let calls = db::query!("SELECT count(*) FROM usage_calls").scalar::<i64>().await?;
    assert_eq!(calls, Some(0), "no person pays");
    let report = reports::month(None, None, "").await?;
    assert!(report.lines.iter().all(|line| line.kind == "trial"));
    assert_eq!(report.lines.iter().map(|line| line.cost_nano).sum::<i64>(), spent);
    let csv = reports::csv(None, "").await?;
    assert_eq!(csv.lines().count(), 10);
    Ok(())
}

#[laravel::test]
async fn a_failed_trial_says_why_and_costs_nothing(app: Application) -> laravel::Result<()> {
    let session = hired().await;
    connect_model().await;
    let deaf = add_model("deaf-model", "transcription").await;
    db::query!("UPDATE providers SET kind = 'openrouter'").update().await?;
    let give = || {
        app.post(format!("/admin/models/{deaf}/trials"))
            .form([("role", "transcription")])
            .attach("file", Attachment::fake("voice.webm", 300))
    };

    let trial: Value = give().with_session(session.clone()).await.assert_ok().json();
    assert_eq!(trial["result"], Value::Null);
    assert_eq!(trial["refusal"], "No ears today");
    assert_eq!(trial["cost_nano"], 0);

    let user = person("ann@example.com").await;
    give().acting_as(&user).await.assert_redirect_to("/admin/login");

    db::query!("UPDATE platform SET day_limit_nano = 0").update().await?;
    give().with_session(session).await.assert_status(409);
    Ok(())
}

#[laravel::test]
async fn a_refusal_keeps_the_words_and_the_bill_of_the_provider(app: Application) -> laravel::Result<()> {
    let session = hired().await;
    let talker = connect_model().await;
    let muddled = add_model("muddled-model", "chat").await;
    let declined: Value = app
        .post(format!("/admin/models/{talker}/trials"))
        .with_session(session.clone())
        .form([("role", "search"), ("text", "forbidden kilns")])
        .await
        .assert_ok()
        .json();
    assert_eq!(declined["refusal"], "I will not look for that", "{declined}");
    assert_eq!(declined["cost_nano"], 7_000_000);

    for (role, purpose) in [
        ("chat", "chat"),
        ("search", "chat"),
        ("image", "image"),
        ("video", "video"),
        ("music", "music"),
        ("speech", "speech"),
        ("embedding", "embedding"),
    ] {
        db::query!("UPDATE ai_models SET kind = {purpose} WHERE id = {muddled}")
            .update()
            .await?;
        let trial: Value = app
            .post(format!("/admin/models/{muddled}/trials"))
            .with_session(session.clone())
            .form([("role", role), ("text", "Hello"), ("lines", "one")])
            .await
            .assert_ok()
            .json();
        assert_eq!(trial["refusal"], "Unavailable", "{role}: {trial}");
        let billed = if role == "speech" { 0 } else { 100_000_000 };
        assert_eq!(trial["cost_nano"], billed, "{role}");
    }
    Ok(())
}

#[laravel::test]
async fn a_removed_provider_leaves_no_model_in_the_roles(app: Application) -> laravel::Result<()> {
    let session = hired().await;
    let main = connect_model().await;
    let spare = add_model("spare-model", "chat").await;
    db::query!(
        "INSERT INTO model_roles (role, model_id, spare_id) VALUES ('chat', NULL, {spare}), ('fast', {main}, {spare})"
    )
    .insert()
    .await?;
    let provider = db::query!("SELECT id FROM providers").scalar::<i64>().await?.unwrap();

    app.delete(format!("/admin/providers/{provider}"))
        .with_session(session)
        .await
        .assert_redirect();

    let kept = db::query!("SELECT count(*) FROM model_roles WHERE model_id IS NOT NULL OR spare_id IS NOT NULL")
        .scalar::<i64>()
        .await?;
    assert_eq!(kept, Some(0));
    Ok(())
}

#[laravel::test]
async fn money_set_aside_is_no_spending_yet(_app: Application) -> laravel::Result<()> {
    let before = budgets::left_today().await?;
    let started = now_ms();
    db::query!(
        "INSERT INTO model_trials (provider_kind, provider_name, model_name, hold_nano, created_at)
         VALUES ('openai', 'Test', 'Filmer', 5000000, {started})"
    )
    .insert()
    .await?;

    assert_eq!(before - budgets::left_today().await?, 5_000_000);
    assert!(reports::month(None, None, "").await?.lines.is_empty());

    db::query!("UPDATE model_trials SET created_at = created_at - 3600000")
        .update()
        .await?;
    charges::release_abandoned().await?;
    let source = db::query!("SELECT cost_source FROM model_trials WHERE cost_nano = 5000000")
        .scalar::<String>()
        .await?;
    assert_eq!(source.as_deref(), Some("estimated"));
    Ok(())
}

#[laravel::test]
async fn new_chats_start_with_the_model_of_the_usual_chat(app: Application) -> laravel::Result<()> {
    let session = hired().await;
    let first = connect_model().await;
    let closed = add_model("closed-model", "chat").await;
    let free = free_model("gift").await;
    db::query!("UPDATE ai_models SET featured = false WHERE id = {closed}")
        .update()
        .await?;
    db::query!("INSERT INTO model_roles (role, model_id) VALUES ('free', {free})")
        .insert()
        .await?;
    let set = async |id: Option<i64>| {
        app.put("/admin/roles/chat")
            .with_session(session.clone())
            .json(json!({ "model_id": id, "spare_id": first }))
            .await
    };

    set(Some(closed)).await.assert_redirect();
    assert_eq!(AiModel::pick(None).await?.id, closed);
    assert_eq!(AiModel::for_chat(None).await?[0].id, closed);

    assert_eq!(AiModel::for_job(Job::Chat).await?.id, closed);
    assert_eq!(
        AiModel::pick(None)
            .await?
            .stand_in(Job::Chat)
            .await?
            .map(|model| model.id),
        Some(first)
    );
    db::query!("UPDATE ai_models SET input_pico = 0, output_pico = 0 WHERE id = {first}")
        .update()
        .await?;
    app.put("/admin/roles/free")
        .with_session(session.clone())
        .json(json!({ "model_id": first, "spare_id": null }))
        .await
        .assert_status(422);

    set(Some(free)).await.assert_status(422);
    set(None).await.assert_status(422);
    assert_eq!(AiModel::pick(None).await?.id, closed);
    Ok(())
}
