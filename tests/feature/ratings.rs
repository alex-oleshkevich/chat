use crate::support::{connect_model, person, settled, start_chat};
use app::actions::stats;
use laravel::testing::prelude::*;

#[laravel::test]
async fn an_answer_is_rated_only_by_those_who_read_it(app: Application) -> laravel::Result<()> {
    let (user, stranger) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let uid = start_chat(&app, &user, "What is new?").await;
    let messages = settled(&app, &user, &uid).await;
    let address = |place: usize| format!("/c/{uid}/messages/{}/rating", messages[place]["id"]);
    let bad = json!({ "good": false, "reason": "wrong" });

    app.put(address(1))
        .acting_as(&user)
        .json(bad.clone())
        .await
        .assert_no_content();
    app.put(address(0))
        .acting_as(&user)
        .json(bad.clone())
        .await
        .assert_status(422);
    app.put(address(1))
        .acting_as(&stranger)
        .json(bad)
        .await
        .assert_not_found();
    app.delete(address(1)).acting_as(&stranger).await.assert_not_found();

    assert_eq!(settled(&app, &user, &uid).await[1]["rating"], false);
    let opinions = stats::overview().await?.opinions;
    assert_eq!(
        (opinions.len(), opinions[0].good, opinions[0].bad, opinions[0].wrong),
        (1, 0, 1, 1)
    );

    app.put(address(1))
        .acting_as(&user)
        .json(json!({ "good": true }))
        .await
        .assert_no_content();
    assert_eq!(settled(&app, &user, &uid).await[1]["rating"], true);
    let opinions = stats::overview().await?.opinions;
    assert_eq!((opinions[0].good, opinions[0].bad, opinions[0].wrong), (1, 0, 0));

    app.delete(address(1)).acting_as(&user).await.assert_no_content();
    assert_eq!(settled(&app, &user, &uid).await[1]["rating"], serde_json::Value::Null);

    Ok(())
}

#[laravel::test]
async fn a_page_that_breaks_is_told_to_the_admins(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;
    let crash = json!({
        "page": "Chat/Show", "error": "Cannot read \"my secret\"",
        "stack": "at a (https://chat.test/build/assets/Show-1.js:1:2)",
    });

    app.post("/crashes").json(crash.clone()).await.assert_status(401);
    for _ in 0..2 {
        app.post("/crashes")
            .acting_as(&user)
            .json(crash.clone())
            .await
            .assert_no_content();
    }

    let troubles = stats::overview().await?.troubles;
    let told = troubles
        .iter()
        .find(|trouble| trouble.name.contains("Chat/Show"))
        .unwrap();
    assert!(
        told.problem.contains("2×") && told.problem.contains("Show-1.js:1:2"),
        "{}",
        told.problem
    );
    assert!(!told.problem.contains("secret"), "{}", told.problem);

    Ok(())
}
