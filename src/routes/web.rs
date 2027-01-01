use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::{LimitBody, LimitUploads, PreventRequestForgery, Throttle, Timeout, ValidateSignature};
use laravel::prelude::*;

use crate::http::guards::ClerkTokens;
use crate::http::handlers::{
    self, admin, app_pages, artifacts, brand, cards, chats, choices, comments, computers, connections, consents,
    crashes, elements, exports, files, folders, guests, imports, installed, invitations, legal, library, locales,
    loops, members, memory, notices, open_skills, people, photos, picks, plans, screens, search, sessions, settings,
    skill_links, skills, takeout, videos, voice, webhooks, workspaces,
};
use crate::http::middleware::{admins_only, refuse_blocked};
use crate::routes::shared;

pub fn routes(route: &mut Router) {
    route
        .put("/locale", locales::update)
        .middleware(Throttle::per_minute(30).bucket("locale"));

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route.get("/register", sessions::join);
        route
            .post("/login", sessions::store)
            .middleware(Throttle::per_minute(20).bucket("login"));
    });

    route
        .get("/enter", app_pages::show)
        .middleware(Throttle::per_minute(60).bucket("enter"))
        .middleware(Authenticate::via::<ClerkTokens>());

    route
        .post("/webhooks/clerk", webhooks::clerk)
        .without_middleware::<PreventRequestForgery>()
        .middleware(Throttle::per_minute(600).bucket("webhooks"));

    route
        .post("/webhooks/paddle", webhooks::paddle)
        .without_middleware::<PreventRequestForgery>()
        .middleware(Throttle::per_minute(600).bucket("webhooks"));

    route
        .post("/webhooks/bepaid", webhooks::bepaid)
        .without_middleware::<PreventRequestForgery>()
        .middleware(Throttle::per_minute(600).bucket("webhooks"));

    route
        .middleware(Throttle::per_minute(120).bucket("shared"))
        .group(|route| {
            route.get("/s/{token}", handlers::shared::show);
            route.get("/s/{token}/raw", handlers::shared::raw);
            route.get("/s/{token}/download", handlers::shared::download);
            route.get("/t/{token}", guests::show);
            route.get("/t/{token}/files/{uid}", guests::file);
            route.get("/t/{token}/artifacts/{uid}", guests::artifact);
            route.get("/t/{token}/artifacts/{uid}/raw", guests::raw);
            route.get("/t/{token}/artifacts/{uid}/download", guests::download);
            route.get("/k/{token}", open_skills::show);
            route.get("/connect/client.json", connections::identity);
            route.get("/cards/video/{id}", cards::video_picture);
        });

    route.get("/manifest.webmanifest", installed::manifest);
    route.get("/offline", installed::offline);
    route.get("/legal/{page}", legal::show);
    route.get("/", chats::create).middleware(refuse_blocked);

    route
        .middleware(Authenticate)
        .middleware(refuse_blocked)
        .group(|route| {
            shared::routes(route, "/c");

            route.post("/logout", sessions::destroy);

            route
                .post("/crashes", crashes::store)
                .middleware(Throttle::per_minute(10).bucket("crashes"));

            route.get("/archive", chats::archive);
            route
                .get("/search/meaning", search::meaning)
                .middleware(Timeout::after(2.minutes()))
                .middleware(Throttle::per_minute(60).bucket("meaning"));

            route
                .middleware(Throttle::per_minute(60).bucket("voice"))
                .middleware(Timeout::after(3.minutes()))
                .group(|route| {
                    route.post("/settings/voice/sample", voice::sample);
                });
            route.get("/c/{uid}", chats::show);
            route.get("/c/{uid}/messages/{id}/screens/{call}", screens::show);
            route.put("/c/{uid}/messages/{id}/screens/{call}", screens::measure);
            route.get("/c/{uid}/messages/{id}/screens/{call}/raw", screens::raw);
            route
                .post("/c/{uid}/messages/{id}/screens/{call}/calls", screens::call)
                .middleware(Throttle::per_minute(60).bucket("screens"));

            route.get("/c/{uid}/people", people::index);
            route
                .post("/c/{uid}/people", people::store)
                .middleware(Throttle::per_hour(60).bucket("people"));
            route.put("/c/{uid}/people/{id}", people::update);
            route.delete("/c/{uid}/people/{id}", people::destroy);
            route.delete("/c/{uid}/invites/{id}", people::destroy_invite);
            route.put("/c/{uid}/link", people::update_link);
            route.post("/c/{uid}/typing", people::typing);

            route.get("/connections", connections::index);
            route.get("/connections/list", connections::list);
            route.get("/connect/done", connections::done);
            route
                .middleware(Throttle::per_minute(20).bucket("connect"))
                .group(|route| {
                    route.post("/connections", connections::store);
                    route.post("/connections/{uid}/login", connections::login);
                    route.post("/connections/{uid}/check", connections::check);
                    route.put("/connections/{uid}/key", connections::replace_key);
                });
            route.patch("/connections/{uid}", connections::update);
            route.put("/connections/{uid}/actions", connections::permit);
            route.delete("/connections/{uid}", connections::destroy);

            route.post("/folders", folders::store);
            route.put("/folders/{id}", folders::update);
            route.delete("/folders/{id}", folders::destroy);

            route.post("/files/{uid}/restore", files::restore);

            route.get("/video/{uid}", videos::show);
            route.get("/sound/{uid}", videos::show);
            route.get("/photo/{uid}", photos::show);
            route
                .post("/photo/{uid}", photos::store)
                .middleware(LimitUploads::megabytes(3))
                .middleware(Timeout::after(6.minutes()))
                .middleware(Throttle::per_minute(20).bucket("photos"));

            route.get("/library", library::index);
            route.get("/a/{uid}", artifacts::open);
            route
                .post("/artifacts/{uid}/download", artifacts::download_counted)
                .middleware(LimitBody::megabytes(5))
                .middleware(Throttle::per_minute(30).bucket("downloads"));
            route.post("/artifacts/{uid}/restore", artifacts::restore);
            route
                .post("/artifacts/{uid}/element", elements::store)
                .middleware(LimitBody::megabytes(5))
                .middleware(Timeout::after(3.minutes()))
                .middleware(Throttle::per_minute(20).bucket("elements"));
            route.post("/artifacts/{uid}/comments", comments::store);
            route.delete("/artifacts/{uid}/comments/{id}", comments::destroy);
            route.get("/c/{uid}/download", exports::chat);

            route.get("/loops", loops::index);
            route.get("/loops/new", loops::create);
            route.post("/loops", loops::store);
            route.get("/loops/{uid}", loops::show);
            route.get("/loops/{uid}/edit", loops::edit);
            route.put("/loops/{uid}", loops::update);
            route.delete("/loops/{uid}", loops::destroy);
            route
                .middleware(Throttle::per_minute(20).bucket("runs"))
                .middleware(Timeout::after(3.minutes()))
                .group(|route| {
                    route.post("/loops/draft", loops::understand);
                    route.post("/loops/{uid}/runs", loops::run);
                    route.post("/c/{uid}/skill", skills::draft);
                });

            route.get("/skills", skills::index);
            route.get("/skills/list", skills::list);
            route.get("/skills/new", skills::create);
            route.post("/skills", skills::store);
            route.get("/skills/{uid}", skills::show);
            route.put("/skills/{uid}", skills::update);
            route.put("/skills/{uid}/access", skills::share);
            route.delete("/skills/{uid}", skills::destroy);
            route.get("/skills/{uid}/link", skill_links::show);
            route.put("/skills/{uid}/link", skill_links::update);
            route.delete("/skills/{uid}/link", skill_links::destroy);
            route
                .post("/skills/{uid}/people", skill_links::store_person)
                .middleware(Throttle::per_hour(30).bucket("skill-people"));
            route.delete("/skills/{uid}/people/{id}", skill_links::destroy_person);
            route.get("/t/{token}/enter", guests::enter);
            route
                .post("/t/{token}", guests::store)
                .middleware(Timeout::after(3.minutes()))
                .middleware(Throttle::per_minute(10).bucket("take-chat"));
            route.get("/k/{token}/enter", open_skills::enter);
            route
                .post("/k/{token}", open_skills::store)
                .middleware(Throttle::per_minute(20).bucket("take-skill"));

            route.get("/notices", notices::index);
            route.put("/notices", notices::read);
            route.put("/notices/{id}", notices::close);
            route
                .post("/devices/test", notices::try_out)
                .middleware(Throttle::per_minute(5).bucket("push-test"));
            route.get("/settings", settings::edit);
            route.put("/settings/profile", settings::update);
            route.get("/settings/access", settings::access);
            route.get("/settings/plan", plans::show);
            route.get("/plans", plans::index);
            route.get("/plan/done", plans::done);
            route
                .middleware(Throttle::per_minute(10).bucket("plan"))
                .group(|route| {
                    route
                        .post("/computer", computers::store)
                        .middleware(Timeout::after(80.seconds()));
                    route.post("/plan/checkout", plans::checkout);
                    route.put("/plan", plans::change);
                    route.post("/plan/end", plans::end);
                    route.delete("/plan/end", plans::go_on);
                    route.post("/plan/portal", plans::portal);
                    route
                        .put("/settings/keys/{kind}", plans::store_key)
                        .middleware(Timeout::after(2.minutes()));
                });
            route.get("/settings/keys", plans::keys);
            route.put("/settings/keys", plans::stop);
            route.delete("/settings/keys/{kind}", plans::destroy_key);

            route.get("/settings/brand", brand::edit);
            route.put("/settings/brand", brand::update);
            route.get("/settings/data", takeout::index);
            route.put("/settings/consent", consents::update);
            route
                .get("/export", takeout::show)
                .middleware(Throttle::per_minute(3).bucket("export"));
            route
                .post("/import", imports::store)
                .middleware(Throttle::per_minute(20).bucket("import"))
                .middleware(LimitBody::megabytes(20))
                .middleware(Timeout::after(2.minutes()));
            route.get("/settings/memory", memory::edit);
            route.put("/settings/memory", memory::update);
            route.put("/settings/memory/on", memory::turn);
            route.get("/settings/voice", voice::index);
            route.put("/settings/voice", voice::update);
            route.get("/settings/models", choices::index);
            route.put("/settings/models/{role}", choices::update);
            route.put("/settings/picker/{id}", picks::update);
            route.get("/settings/notifications", notices::edit_wishes);
            route.put("/settings/notifications", notices::update_wishes);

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
            route.get("/chat-invite/{token}", people::show);
            route.post("/chat-invite/{token}", people::accept);
        });

    route.prefix("/admin").group(|route| {
        route.get("/login", admin::sessions::create);
        route
            .post("/login", admin::sessions::store)
            .middleware(Throttle::per_minute(10).bucket("admin-login"));
        route.middleware(ValidateSignature).group(|route| {
            route.get("/welcome/{id}/{version}", admin::sessions::welcome);
            route.post("/welcome/{id}/{version}", admin::sessions::accept);
        });
    });
    route.prefix("/admin").middleware(admins_only).group(|route| {
        route.get("/", admin::overview::index);
        route.post("/logout", admin::sessions::destroy);
        route.get("/spending", admin::overview::spending);
        route.get("/spending/download", admin::overview::download);

        route.get("/accounts", admin::accounts::index);
        route.put("/platform", admin::accounts::update_platform);
        route.get("/accounts/{id}", admin::accounts::show);
        route.put("/accounts/{id}", admin::accounts::update);
        route.put("/accounts/{id}/plan", admin::plans::give);
        route.post("/accounts/{id}/extras", admin::plans::add);
        route.get("/plans", admin::plans::index);
        route.put("/computers", computers::update);
        route.put("/plans", admin::plans::update);
        route.get("/profit", admin::plans::profit);
        route.put("/profit/bills", admin::plans::save_bills);

        route.get("/models", admin::models::index);
        route.post("/models", admin::models::store_model);
        route.put("/models/{id}/open", admin::models::open);
        route.delete("/models/{id}", admin::models::destroy_model);
        route
            .post("/models/{id}/trials", admin::trials::store)
            .middleware(Throttle::per_minute(30).bucket("trials"))
            .middleware(LimitUploads::megabytes(21))
            .middleware(Timeout::after(15.minutes()));
        route
            .post("/providers", admin::models::store_provider)
            .middleware(Timeout::after(3.minutes()));
        route
            .get("/providers/{id}/catalog", admin::models::show_catalog)
            .middleware(Timeout::after(3.minutes()));
        route.delete("/providers/{id}", admin::models::destroy_provider);
        route.put("/roles/{role}", admin::models::update_role);
        route
            .post("/check", admin::models::check)
            .middleware(Throttle::per_minute(6).bucket("check"))
            .middleware(Timeout::after(10.minutes()));

        route.get("/cards", cards::index);

        route.get("/connections", admin::connections::index);
        route.put("/connections", admin::connections::update);

        route.get("/services", admin::services::index);
        route.post("/services", admin::services::store);
        route.delete("/services/{host}", admin::services::destroy);

        route.get("/staff", admin::staff::index);
        route.post("/staff", admin::staff::store);
        route.put("/staff/{id}", admin::staff::update);
        route.delete("/staff/{id}", admin::staff::destroy);
    });

    route.fallback(async || laravel::abort(404));
}
