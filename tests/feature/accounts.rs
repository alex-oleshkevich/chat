use crate::support::person;
use app::models::User;
use laravel::mail;
use laravel::testing::prelude::*;

#[laravel::test]
async fn a_guest_sees_what_the_service_is(app: Application) {
    app.get("/").await.assert_ok().assert_see("Landing");
}

#[laravel::test]
async fn guests_are_sent_to_sign_in(app: Application) {
    for path in ["/inbox", "/settings", "/team", "/archive"] {
        app.get(path).await.assert_redirect_to("/login");
    }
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
