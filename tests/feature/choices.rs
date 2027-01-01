use std::time::Duration;

use app::actions::{accounts, catalog, choices};
use app::models::{AiModel, Job, User};
use laravel::db;
use laravel::http::client;
use laravel::testing::prelude::*;
use serde_json::Value;

use crate::support::{add_model, connect_model, person, settled, start_chat};

#[laravel::test]
async fn a_person_chooses_who_draws_for_them(app: Application) -> laravel::Result<()> {
    let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let usual = add_model("painter", "image").await;
    let mine = add_model("artist", "image").await;
    let film = add_model("film-model", "video").await;
    let choose = async |role: &str, id: Option<i64>| {
        app.put(format!("/settings/models/{role}"))
            .acting_as(&ann)
            .json(json!({ "model_id": id }))
            .await
    };

    choose("image", Some(mine)).await.assert_status(204);
    assert_eq!(choices::model(ann.id, Job::Image).await?.id, mine);
    assert_eq!(choices::model(bob.id, Job::Image).await?.id, usual);

    app.get("/settings/models")
        .acting_as(&ann)
        .await
        .assert_inertia()
        .component("Settings/Models")
        .equals("choices.0.role", "image")
        .equals("choices.0.auto", "painter")
        .equals("choices.0.chosen", mine)
        .has_count("choices.0.offers", 2);

    choose("image", Some(film)).await.assert_status(422);
    choose("fast", Some(mine)).await.assert_not_found();

    db::query!("UPDATE ai_models SET problem = 'gone' WHERE id = {mine}")
        .update()
        .await?;
    assert_eq!(choices::model(ann.id, Job::Image).await?.id, usual);

    db::query!("UPDATE ai_models SET problem = NULL WHERE id = {mine}")
        .update()
        .await?;
    choose("image", None).await.assert_status(204);
    assert_eq!(choices::model(ann.id, Job::Image).await?.id, usual);
    Ok(())
}

#[laravel::test]
async fn a_dear_video_waits_for_a_yes(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("film-model", "video").await;
    let dear = add_model("veo", "video").await;
    db::query!("UPDATE ai_models SET unit_nano = 10000000, lengths = '[4,6,8]' WHERE id = {dear}")
        .update()
        .await?;
    let uid = start_chat(&app, &user, "make a video in veo").await;

    let mut chat = String::new();
    for _ in 0..200 {
        let page: Value = app.get(format!("/c/{uid}/messages")).acting_as(&user).await.json();
        chat = page.to_string();
        if chat.contains("asking") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(chat.contains("% of your plan"), "{chat}");
    let ordered = db::query!("SELECT count(*) FROM videos").scalar::<i64>().await?;
    assert_eq!(ordered, Some(0));
    Ok(())
}

#[laravel::test]
async fn people_get_only_the_media_models_that_can_do_the_work(_app: Application) -> laravel::Result<()> {
    let sold = |slug: &str, gives: &str, pricing: Value| {
        json!({ "id": slug, "name": slug, "pricing": pricing,
            "architecture": { "input_modalities": ["text", "image"], "output_modalities": [gives] } })
    };
    let picture = || json!({ "prompt": "0", "completion": "0", "image_output": "0.00001" });
    let film = || json!({ "prompt": "0", "completion": "0" });
    let listing = json!({ "data": [
        sold("acme/draws", "image", picture()),
        sold("acme/only-changes", "image", picture()),
        sold("acme/films", "video", film()),
        sold("acme/talking-heads", "video", film()),
        sold("acme/says", "speech", json!({ "prompt": "0.00001", "completion": "0" })),
        sold("acme/says-by-the-minute", "speech", json!({ "prompt": "0.00001", "completion": "0.001" })),
        sold("acme/hears", "transcription", json!({ "prompt": "0.00001", "completion": "0" })),
        sold("acme/hears-by-tokens", "transcription", json!({ "prompt": "0.00001", "completion": "0.001" })),
    ] });
    let sizes = json!({ "values": ["1:1", "16:9"] });
    let images = json!({ "data": [
        { "id": "acme/draws", "supported_parameters": { "aspect_ratio": sizes, "input_references": { "min": 0, "max": 4 } } },
        { "id": "acme/only-changes", "supported_parameters": { "aspect_ratio": sizes, "input_references": { "min": 1, "max": 4 } } },
    ] });
    let videos = json!({ "data": [
        { "id": "acme/films", "supported_durations": [2, 4, 8, 12], "supported_resolutions": ["720p"], "supported_frame_images": ["first_frame"],
            "required_input_modalities": ["text"], "pricing_skus": { "duration_seconds_720p": "0.05" } },
        { "id": "acme/talking-heads", "supported_durations": [4], "supported_resolutions": ["720p"], "supported_frame_images": ["first_frame"],
            "required_input_modalities": ["audio"], "pricing_skus": { "duration_seconds_720p": "0.05" } },
    ] });
    let prices = json!({ "models": {
        "acme/films": { "cost": { "video": { "output": { "unit": "second", "price": 0.07 } } } },
    } });
    let _api = client::fake()
        .with("https://openrouter.ai/api/v1/models*", listing)
        .with("https://openrouter.ai/api/v1/images/models*", images)
        .with("https://openrouter.ai/api/v1/videos/models*", videos)
        .with("https://openrouter.ai/api/v1/*", json!({ "data": {} }))
        .with("https://models.dev/*", prices);
    db::query!(
        "INSERT INTO providers (kind, name, base_url, key_hint, created_at)
         VALUES ('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', '', 1)"
    )
    .insert()
    .await?;

    catalog::check_all().await?;

    let open = db::query!("SELECT slug FROM ai_models WHERE featured = false ORDER BY slug")
        .select_as::<String>()
        .await?;
    assert_eq!(open, ["acme/draws", "acme/films", "acme/hears", "acme/says"]);
    let lengths = db::query!("SELECT lengths FROM ai_models WHERE slug = 'acme/films'")
        .scalar::<String>()
        .await?;
    assert_eq!(lengths.as_deref(), Some("[4,8]"));
    let second = db::query!("SELECT unit_nano FROM ai_models WHERE slug = 'acme/films'")
        .scalar::<i64>()
        .await?;
    assert_eq!(second, Some(70_000_000));
    // The operator has not opened them yet.
    assert!(AiModel::for_job(Job::Image).await.is_err());
    assert!(choices::named(Job::Image, "draws").await.is_err());
    Ok(())
}

#[laravel::test]
async fn a_picture_costs_what_the_receipts_say(_app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let painter = add_model("acme/draws", "image").await;
    db::query!("UPDATE providers SET kind = 'openrouter', base_url = 'https://openrouter.ai/api/v1'")
        .update()
        .await?;
    let (user_id, workspace_id) = (user.id, user.workspace_id);
    for cost in [30_000_000_i64, 40_000_000, 50_000_000] {
        let id = db::query!(
            "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
               model_name, status, hold_nano, cost_nano, cost_source, created_at)
             VALUES ({workspace_id}, {user_id}, 'tool', 'platform_key', 'image', 'openrouter', 'OpenRouter', 'acme/draws', 'Draws',
               'settled', 1, {cost}, 'provider', 1) RETURNING id"
        )
        .insert_returning_id()
        .await?;
        db::query!("INSERT INTO usage_entries (call_id, seq, meter, quantity, amount_nano, created_at) VALUES ({id}, 0, 'image', 1, {cost}, 1)")
            .insert()
            .await?;
    }
    let listing = json!({ "data": [{ "id": "acme/draws", "name": "Draws", "pricing": { "image_output": "0.000001" },
        "architecture": { "input_modalities": ["text"], "output_modalities": ["image"] } }] });
    let _api = client::fake()
        .with("https://openrouter.ai/api/v1/models*", listing)
        .with("https://openrouter.ai/api/v1/*", json!({ "data": {} }));

    catalog::check_all().await?;

    let price = db::query!("SELECT unit_nano FROM ai_models WHERE id = {painter}")
        .scalar::<i64>()
        .await?;
    assert_eq!(price, Some(40_000_000));
    Ok(())
}

#[laravel::test]
async fn a_person_keeps_a_short_list_of_models(app: Application) -> laravel::Result<()> {
    let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
    let usual = connect_model().await;
    let rare = add_model("rare-model", "chat").await;
    let painter = add_model("painter", "image").await;
    let show = async |id: i64, shown: bool| {
        app.put(format!("/settings/picker/{id}"))
            .acting_as(&ann)
            .json(json!({ "shown": shown }))
            .await
    };
    let list = async |user: &User| -> laravel::Result<Vec<i64>> {
        let models = AiModel::for_chat(Some(user.id)).await?;
        Ok(models
            .into_iter()
            .filter(|model| model.shown)
            .map(|model| model.id)
            .collect())
    };

    show(usual, false).await.assert_status(204);
    assert_eq!(list(&ann).await?, [rare]);
    assert_eq!(list(&bob).await?, [usual, rare]);

    show(painter, true).await.assert_not_found();
    app.put(format!("/settings/picker/{rare}"))
        .json(json!({ "shown": true }))
        .await
        .assert_unauthorized();

    accounts::close(ann).await?;
    let left = db::query!("SELECT count(*) FROM model_picks").scalar::<i64>().await?;
    assert_eq!(left, Some(0));
    Ok(())
}

#[laravel::test]
async fn people_reach_only_the_models_the_operator_opened(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let usual = connect_model().await;
    let (rare, painter) = (
        add_model("rare-model", "chat").await,
        add_model("painter", "image").await,
    );
    add_model("usual-painter", "image").await;
    choices::choose(user.id, Job::Chat, Some(rare)).await?;
    choices::choose(user.id, Job::Image, Some(painter)).await?;
    let uid = start_chat(&app, &user, "Hello").await;
    settled(&app, &user, &uid).await;
    choices::offered(Job::Research, rare).await?;

    db::query!("UPDATE ai_models SET featured = false WHERE id IN ({rare}, {painter})")
        .update()
        .await?;

    let models = AiModel::for_chat(Some(user.id)).await?;
    assert_eq!(models.iter().map(|model| model.id).collect::<Vec<_>>(), [usual]);
    assert_eq!(choices::model(user.id, Job::Chat).await?.id, usual);
    assert_eq!(choices::model(user.id, Job::Image).await?.slug, "usual-painter");
    assert!(choices::choose(user.id, Job::Image, Some(painter)).await.is_err());
    assert!(AiModel::pick(Some(rare)).await.is_err());
    assert!(choices::offered(Job::Research, rare).await.is_err());

    app.post(format!("/c/{uid}/messages"))
        .acting_as(&user)
        .json(json!({ "client_id": "client-compare", "content": "Hi", "compare": [usual, rare] }))
        .await
        .assert_status(409);
    app.put(format!("/settings/picker/{rare}"))
        .acting_as(&user)
        .json(json!({ "shown": true }))
        .await
        .assert_not_found();
    app.patch(format!("/c/{uid}"))
        .acting_as(&user)
        .json(json!({ "model_id": rare }))
        .await
        .assert_status(409);
    Ok(())
}

#[laravel::test]
async fn new_chats_start_with_the_main_model(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    let mine = add_model("my-model", "chat").await;
    app.put(format!("/settings/picker/{mine}"))
        .acting_as(&user)
        .json(json!({ "shown": false }))
        .await
        .assert_status(204);

    app.put("/settings/models/chat")
        .acting_as(&user)
        .json(json!({ "model_id": mine }))
        .await
        .assert_status(204);

    let models = AiModel::for_chat(Some(user.id)).await?;
    let main: Vec<_> = models.iter().filter(|model| model.main).collect();
    assert_eq!(main.len(), 1);
    assert!(main[0].id == mine && main[0].shown);

    let uid = start_chat(&app, &user, "Hello").await;
    let model_id = db::query!("SELECT model_id FROM chats WHERE uid = {uid}")
        .scalar::<i64>()
        .await?;
    assert_eq!(model_id, Some(mine));
    Ok(())
}

#[laravel::test]
async fn a_research_is_done_by_a_model_that_can_and_is_not_dear(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let usual = connect_model().await;
    let cheap = add_model("cheap", "chat").await;
    let small = add_model("small-window", "chat").await;
    let talker = add_model("talker", "chat").await;
    let free = add_model("acme/gift:free", "chat").await;
    db::query!(
        "UPDATE ai_models SET uses_tools = id <> {talker}, context_tokens = CASE WHEN id = {small} THEN 32000 ELSE 200000 END,
           input_pico = CASE id WHEN {usual} THEN 5000000 WHEN {cheap} THEN 500000 ELSE 0 END"
    )
    .update()
    .await?;

    assert_eq!(choices::model(user.id, Job::Research).await?.id, cheap);

    for unfit in [small, talker, free] {
        app.put("/settings/models/research")
            .acting_as(&user)
            .json(json!({ "model_id": unfit }))
            .await
            .assert_status(422);
    }
    app.put("/settings/models/research")
        .acting_as(&user)
        .json(json!({ "model_id": usual }))
        .await
        .assert_status(204);
    assert_eq!(choices::model(user.id, Job::Research).await?.id, usual);
    Ok(())
}
