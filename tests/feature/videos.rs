use app::actions::videos;
use laravel::db;
use laravel::testing::prelude::*;

use crate::support::{add_model, connect_model, person, settled, start_chat};

#[laravel::test]
async fn an_ordered_video_comes_into_the_answer_by_itself(app: Application) {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("film-model", "video").await;

    let uid = start_chat(&app, &user, "make a video").await;
    let answer = &settled(&app, &user, &uid).await[1];
    assert_eq!(answer["status"], "done", "{answer}");
    assert_eq!(answer["videos"][0]["title"], "A cat runs");
    assert_eq!(answer["videos"][0]["failed"], false);

    videos::collect().await.unwrap();

    let answer = &settled(&app, &user, &uid).await[1];
    assert_eq!(answer["videos"], json!([]));
    assert_eq!(answer["files"][0]["kind"], "video");
    assert_eq!(answer["files"][0]["name"], "A cat runs.mp4");
    let paid = db::query!("SELECT cost_nano FROM usage_calls WHERE kind = 'video' AND status = 'settled'")
        .scalar::<i64>()
        .await
        .unwrap();
    assert_eq!(paid, Some(250_000_000));
}

#[laravel::test]
async fn a_video_of_someone_who_left_does_not_hold_up_the_others(app: Application) -> laravel::Result<()> {
    let (gone, stays) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    add_model("film-model", "video").await;
    for user in [&gone, &stays] {
        let uid = start_chat(&app, user, "make a video").await;
        settled(&app, user, &uid).await;
    }
    let id = gone.id;
    db::query!("UPDATE members SET disabled_at = 1 WHERE user_id = {id}")
        .update()
        .await?;

    videos::collect().await?;

    let states = db::query!("SELECT status FROM videos ORDER BY id")
        .select_as::<String>()
        .await?;
    assert_eq!(states, ["failed", "done"]);
    Ok(())
}

#[laravel::test]
async fn a_video_longer_than_the_limit_allows_says_how_long_it_may_be(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    connect_model().await;
    add_model("film-model", "video").await;
    db::query!("UPDATE ai_models SET unit_nano = 1000000000 WHERE slug = 'film-model'")
        .update()
        .await?;
    db::query!("UPDATE platform SET trial_nano = 4900000000")
        .update()
        .await?;

    let uid = start_chat(&app, &user, "make a video").await;

    let answer = &settled(&app, &user, &uid).await[1];
    assert_eq!(answer["videos"], json!([]));
    let told = db::query!("SELECT detail FROM message_steps WHERE tool = 'make_video'")
        .scalar::<String>()
        .await?
        .unwrap_or_default();
    assert!(told.contains("enough for a video of 4 seconds"), "{told}");
    Ok(())
}
