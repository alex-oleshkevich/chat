use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::{Throttle, ValidateSignature};
use laravel::prelude::*;

use crate::http::handlers::{
    answers, chats, folders, invitations, locales, members, messages, operator, passwords, registration, search,
    sessions, settings, usage, verification, workspaces,
};
use crate::http::middleware::{operator_only, refuse_blocked};

pub fn routes(route: &mut Router) {
    route
        .put("/locale", locales::update)
        .middleware(Throttle::per_minute(30).bucket("locale"));

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route.post("/login", sessions::store);
        route.get("/register", registration::create);
        route
            .post("/register", registration::store)
            .middleware(Throttle::per_hour(10).bucket("register"));
        route.get("/forgot-password", passwords::create);
        route
            .post("/forgot-password", passwords::store)
            .middleware(Throttle::per_minute(5).bucket("forgot"));
        route.get("/reset-password/{token}", passwords::edit);
        route
            .post("/reset-password", passwords::update)
            .middleware(Throttle::per_minute(5).bucket("reset"));
    });

    route
        .middleware(Authenticate)
        .middleware(refuse_blocked)
        .group(|route| {
            route.post("/logout", sessions::destroy);
            route
                .post("/verify-email", verification::store)
                .middleware(Throttle::per_minute(3).bucket("verify-send"));
            route
                .get("/verify-email/{id}/{hash}", verification::show)
                .middleware(Throttle::per_minute(6).bucket("verify"));

            route.get("/", chats::create);
            route.get("/archive", chats::archive);
            route
                .get("/search", search::index)
                .middleware(Throttle::per_minute(240).bucket("search"));

            route
                .middleware(Throttle::per_minute(60).bucket("answers"))
                .group(|route| {
                    route.post("/chats", chats::store);
                    route.post("/c/{uid}/messages", messages::store);
                    route.post("/c/{uid}/messages/{id}/answers", answers::store);
                });
            route.get("/c/{uid}", chats::show);
            route.patch("/c/{uid}", chats::update);
            route.delete("/c/{uid}", chats::destroy);
            route.post("/c/{uid}/restore", chats::restore);
            route.get("/c/{uid}/events", chats::events);
            route.get("/c/{uid}/messages", messages::index);
            route.put("/c/{uid}/messages/{id}/open", messages::open);
            route.delete("/c/{uid}/answer", answers::destroy);

            route.post("/folders", folders::store);
            route.put("/folders/{id}", folders::update);
            route.delete("/folders/{id}", folders::destroy);

            route.get("/usage", usage::index);
            route.get("/settings", settings::edit);
            route.put("/settings/profile", settings::update);
            route
                .put("/settings/email", settings::update_email)
                .middleware(Throttle::per_minute(5).bucket("email"));
            route
                .put("/settings/password", settings::update_password)
                .middleware(Throttle::per_minute(5).bucket("password"));

            route.put("/workspace", workspaces::update);
            route.post("/workspaces/{id}/open", workspaces::open);
            route.get("/team", members::index);
            route.put("/members/{id}", members::update);
            route.delete("/members/{id}", members::destroy);
            route
                .post("/invitations", invitations::store)
                .middleware(Throttle::per_hour(30).bucket("invitations"));
            route.delete("/invitations/{id}", invitations::destroy);
            route.middleware(ValidateSignature).group(|route| {
                route.get("/join/{id}", invitations::show);
                route.post("/join/{id}", invitations::accept);
            });
        });

    route.prefix("/operator").middleware(operator_only).group(|route| {
        route.get("/", operator::index);
        route.put("/platform", operator::update_platform);
        route.post("/providers", operator::store_provider);
        route.get("/providers/{id}/catalog", operator::show_catalog);
        route.delete("/providers/{id}", operator::destroy_provider);
        route.post("/models", operator::store_model);
        route.put("/models/{id}/default", operator::make_default);
        route.delete("/models/{id}", operator::destroy_model);
        route.put("/accounts/{id}", operator::update_account);
        route.post("/accounts/{id}/reset-link", operator::store_reset_link);
    });

    route.fallback(async || laravel::abort(404));
}
