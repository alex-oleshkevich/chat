use crate::support::person;
use app::actions::admins;
use laravel::db;
use laravel::testing::prelude::*;

const PASSWORD: &str = "a very long password";

fn path_of(link: &str) -> String {
    let path = link.split_once("/admin").unwrap().1;

    format!("/admin{path}")
}

async fn hired(app: &Application, email: &str) -> String {
    let link = path_of(&admins::invite(email, "Rita").await.unwrap());
    app.post(&link)
        .form([("password", PASSWORD)])
        .await
        .assert_redirect_to("/admin");

    link
}

#[laravel::test]
async fn a_customer_account_does_not_open_the_admin_area(app: Application) {
    let user = person("ann@example.com").await;

    for path in ["/admin", "/admin/models", "/admin/accounts", "/admin/staff"] {
        app.get(path).await.assert_redirect_to("/admin/login");
        app.get(path).acting_as(&user).await.assert_redirect_to("/admin/login");
    }
    app.post("/admin/login")
        .form([("email", "ann@example.com"), ("password", PASSWORD)])
        .await
        .assert_invalid(&["email"]);
}

#[laravel::test]
async fn the_link_to_choose_a_password_works_once(app: Application) {
    let link = hired(&app, "rita@example.com").await;

    app.get(&link).await.assert_not_found();
    app.post(&link)
        .form([("password", "another long password")])
        .await
        .assert_not_found();
}

#[laravel::test]
async fn an_admin_signs_in_and_loses_access_when_it_is_closed(app: Application) {
    hired(&app, "rita@example.com").await;

    app.post("/admin/login")
        .form([("email", "rita@example.com"), ("password", "wrong password")])
        .await
        .assert_invalid(&["email"]);
    let entered = app
        .post("/admin/login")
        .form([("email", "Rita@example.com"), ("password", PASSWORD)])
        .await;
    entered.assert_redirect_to("/admin");

    db::query!("UPDATE admins SET disabled_at = 1").update().await.unwrap();
    app.post("/admin/login")
        .form([("email", "rita@example.com"), ("password", PASSWORD)])
        .await
        .assert_invalid(&["email"]);
}
