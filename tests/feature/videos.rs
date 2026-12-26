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
