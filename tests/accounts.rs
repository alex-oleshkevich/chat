mod support;

use app::models::User;
use laravel::testing::prelude::*;
use laravel::{db, mail};
use support::person;

const SIGN_UP: [(&str, &str); 3] = [
    ("name", "Ann"),
    ("email", "Ann@Example.com"),
    ("password", "correct horse battery"),
];

#[laravel::test]
async fn signing_up_creates_an_account_with_its_own_workspace(app: Application) -> laravel::Result<()> {
    let mail = mail::fake();

    app.post("/register").form(SIGN_UP).await.assert_redirect();

    let user = User::query()
        .filter(User::email.eq("ann@example.com"))
        .first_or_fail()
        .await?;
    let user_id = user.id;
    let owned = db::query!("SELECT count(*) FROM members WHERE user_id = {user_id} AND role = 'owner'")
        .scalar::<i64>()
        .await?;
    assert_eq!(owned, Some(1));
    assert!(user.email_verified_at.is_none());
    assert_eq!(user.locale, "en");
    assert_eq!(mail.queued::<laravel::auth::VerificationEmail>().len(), 1);

    app.get("/").acting_as(&user).await.assert_ok();
    Ok(())
}

#[laravel::test]
async fn sign_up_can_be_closed(app: Application) -> laravel::Result<()> {
    db::query!("UPDATE platform SET signup_open = 0").update().await?;

    app.post("/register").form(SIGN_UP).await.assert_forbidden();
    assert_eq!(User::all().await?.len(), 0);
    Ok(())
}

#[laravel::test]
async fn signing_in_needs_the_right_password(app: Application) {
    person("ann@example.com").await;

    app.post("/login")
        .form([("email", "ann@example.com"), ("password", "wrong")])
        .await
        .assert_invalid(&["email"]);
    app.post("/login")
        .form([("email", "ANN@example.com"), ("password", "correct horse battery")])
        .await
        .assert_redirect_to("/");
}

#[laravel::test]
async fn guests_are_sent_to_sign_in(app: Application) {
    for path in ["/", "/usage", "/settings", "/team", "/archive"] {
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
    let (ann, mut ben, eve) = (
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
    laravel::model::update!(ben {
        email_verified_at: None
    })
    .await?;
    app.post(&link).acting_as(&ben).await.assert_forbidden();
    laravel::model::update!(ben {
        email_verified_at: laravel::now()
    })
    .await?;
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
async fn customers_cannot_tell_that_the_operator_area_exists(app: Application) -> laravel::Result<()> {
    let mut user = person("ann@example.com").await;

    app.get("/operator").await.assert_not_found();
    app.get("/operator").acting_as(&user).await.assert_not_found();
    app.put("/operator/platform")
        .acting_as(&user)
        .json(json!({}))
        .await
        .assert_not_found();

    laravel::model::update!(user { is_operator: true }).await?;
    app.get("/operator").acting_as(&user).await.assert_ok();
    Ok(())
}
