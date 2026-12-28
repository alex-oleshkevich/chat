use crate::support::{connect_model, person, settled, start_chat};
use app::models::User;
use laravel::testing::prelude::*;
use laravel::{db, mail};

#[laravel::test]
async fn a_guest_sees_what_the_service_is(app: Application) {
    app.get("/").await.assert_ok().assert_see("Landing");
}

#[laravel::test]
async fn guests_are_sent_to_sign_in(app: Application) {
    for path in ["/notices", "/settings", "/team", "/archive"] {
        app.get(path).await.assert_redirect_to("/login");
    }
}

#[laravel::test]
async fn the_site_can_be_installed(app: Application) {
    let manifest: serde_json::Value = app.get("/manifest.webmanifest").await.assert_ok().json();
    let icons = manifest["icons"].as_array().unwrap().iter();
    let screens = manifest["screenshots"].as_array().unwrap().iter();
    for picture in icons.chain(screens) {
        let path = format!("public{}", picture["src"].as_str().unwrap());
        assert!(std::path::Path::new(&path).exists(), "{path}");
    }

    app.get("/offline").await.assert_ok().assert_see("No connection");
}

#[laravel::test]
async fn a_blocked_account_is_signed_out(app: Application) -> laravel::Result<()> {
    let mut user = person("ann@example.com").await;
    laravel::model::update!(user {
        blocked_at: laravel::now()
    })
    .await?;

    app.get("/").acting_as(&user).await.assert_redirect_to("/login");
    app.get("/settings").acting_as(&user).await.assert_redirect_to("/login");
    Ok(())
}

#[laravel::test]
async fn a_guest_reads_in_the_language_of_the_browser_until_they_choose(app: Application) {
    for (browser, page) in [
        ("ru-RU,ru;q=0.9,en;q=0.8", "ru"),
        ("be,uk;q=0.8", "uk"),
        ("de-DE", "en"),
    ] {
        app.get("/")
            .header("accept-language", browser)
            .await
            .assert_ok()
            .assert_see_html(&format!(r#"<html lang="{page}">"#));
    }

    app.get("/")
        .with_session(json!({ "locale": "en" }))
        .header("accept-language", "ru-RU")
        .await
        .assert_see_html(r#"<html lang="en">"#);
}

#[laravel::test]
async fn the_chosen_language_is_kept(app: Application) -> laravel::Result<()> {
    let user = person("ann@example.com").await;

    app.put("/locale")
        .acting_as(&user)
        .form([("locale", "ru")])
        .await
        .assert_redirect();
    assert_eq!(User::find_or_fail(user.id).await?.locale, "ru");
    app.put("/locale")
        .acting_as(&user)
        .form([("locale", "xx")])
        .await
        .assert_status(422);
    Ok(())
}

#[laravel::test]
async fn an_invitation_works_once_and_only_for_its_address(app: Application) -> laravel::Result<()> {
    let mail = mail::fake();
    let (ann, ben, eve) = (
        person("ann@example.com").await,
        person("ben@example.com").await,
        person("eve@example.com").await,
    );

    app.post("/invitations")
        .acting_as(&ann)
        .form([("email", "ben@example.com"), ("role", "member")])
        .await
        .assert_redirect();
    let link = mail.queued::<app::mail::Invited>()[0].mailable().url.clone();

    app.post(&link).acting_as(&eve).await.assert_forbidden();
    app.post(link.replace("/join/", "/join/9"))
        .acting_as(&ben)
        .await
        .assert_forbidden();
    app.post(&link).acting_as(&ben).await.assert_redirect_to("/");
    app.post(&link).acting_as(&ben).await.assert_not_found();

    assert_eq!(User::find_or_fail(ben.id).await?.workspace_id, ann.workspace_id);
    app.get("/team")
        .acting_as(&User::find_or_fail(ben.id).await?)
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn the_owner_cannot_be_removed_and_members_cannot_manage(app: Application) -> laravel::Result<()> {
    let ann = person("ann@example.com").await;

    app.delete(format!("/members/{}", ann.id))
        .acting_as(&ann)
        .await
        .assert_status(422);
    app.put(format!("/members/{}", ann.id))
        .acting_as(&ann)
        .form([("role", "member")])
        .await
        .assert_invalid(&["role"]);
    Ok(())
}

#[laravel::test]
async fn a_removed_colleague_loses_the_chats_of_the_team(app: Application) -> laravel::Result<()> {
    let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    let (ann_id, bob_id) = (ann.id, bob.id);
    db::query!(
        "INSERT INTO members (workspace_id, user_id, role, created_at) SELECT workspace_id, {bob_id}, 'member', 1 FROM users WHERE id = {ann_id}"
    )
    .insert()
    .await?;
    let uid = start_chat(&app, &ann, "What is new?").await;
    settled(&app, &ann, &uid).await;
    db::query!(
        "INSERT INTO chat_members (chat_id, user_id, role, created_at) SELECT id, {bob_id}, 'writer', 1 FROM chats"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, created_at, updated_at)
         SELECT 'of-bob', workspace_id, {bob_id}, 'of-bob', 'Mine', 1, 1 FROM users WHERE id = {ann_id}"
    )
    .insert()
    .await?;
    let opens = async || {
        db::query!("SELECT count(*) FROM chat_access WHERE user_id = {bob_id}")
            .scalar::<i64>()
            .await
    };
    assert_eq!(opens().await?, Some(2));

    app.delete(format!("/members/{bob_id}"))
        .acting_as(&ann)
        .await
        .assert_redirect();
    assert_eq!(opens().await?, Some(0));
    Ok(())
}
