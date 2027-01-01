use laravel::http::middleware::{LimitBody, LimitUploads, Throttle, Timeout};
use laravel::prelude::*;

use crate::http::handlers::{
    answers, artifacts, attention, chats, comparisons, connections, differences, drafts, exports, files, folders,
    forks, loops, messages, notices, queue, ratings, researches, screens, search, summaries, timezones, voice,
};

/// What the website and the app both do, with the same limits. A chat stands under `/c` on the website and under `/chats`
/// in the API.
pub fn routes(route: &mut Router, chat: &str) {
    route.put("/timezone", timezones::update);

    route.get("/chats/older", chats::older);
    route
        .middleware(Throttle::per_minute(60).bucket("answers"))
        .group(|route| {
            route.post("/chats", chats::store);
            route.prefix(chat).group(|route| {
                route.post("/{uid}/messages", messages::store);
                route.post("/{uid}/messages/{id}/answers", answers::store);
                route
                    .post("/{uid}/comparisons/{id}/differences", differences::store)
                    .middleware(Timeout::after(3.minutes()));
            });
        });
    route.prefix(chat).group(|route| {
        route.patch("/{uid}", chats::update);
        route.delete("/{uid}", chats::destroy);
        route.post("/{uid}/restore", chats::restore);
        route.get("/{uid}/events", chats::events);
        route
            .get("/{uid}/search", search::inside)
            .middleware(Throttle::per_minute(240).bucket("search"));
        route.delete("/{uid}/answer", answers::destroy);
        route.put("/{uid}/comparisons/{id}", comparisons::update);
        route.put("/{uid}/attention", attention::update);

        route.get("/{uid}/messages", messages::index);
        route.put("/{uid}/messages/{id}/open", messages::open);
        route.get("/{uid}/messages/{id}/sources/{number}", messages::source);
        route.put("/{uid}/messages/{id}/steps/{call}", screens::decide);
        route.post("/{uid}/messages/{id}/report", researches::update);
        route.put("/{uid}/messages/{id}/rating", ratings::update);
        route.delete("/{uid}/messages/{id}/rating", ratings::destroy);
        route.put("/{uid}/messages/{id}/summary", summaries::update);
        route
            .get("/{uid}/messages/{id}/download", exports::message)
            .middleware(Throttle::per_minute(30).bucket("downloads"));
        route
            .post("/{uid}/messages/{id}/forks", forks::store)
            .middleware(Throttle::per_minute(10).bucket("forks"));

        route.get("/{uid}/queue", queue::index);
        route
            .post("/{uid}/queue", queue::store)
            .middleware(Throttle::per_minute(120).bucket("queue"));
        route.put("/{uid}/queue", queue::update);
        route.delete("/{uid}/queue/{client_id}", queue::destroy);
    });

    route.get("/drafts/{place}", drafts::show);
    route.get("/drafts/{place}/questions/{client_id}", drafts::question);
    route
        .put("/drafts/{place}", drafts::update)
        .middleware(Throttle::per_minute(240).bucket("drafts"));

    route
        .get("/search", search::index)
        .middleware(Throttle::per_minute(240).bucket("search"));
    route
        .middleware(Throttle::per_minute(60).bucket("voice"))
        .middleware(Timeout::after(3.minutes()))
        .group(|route| {
            route
                .post("/voice", voice::store)
                .middleware(LimitUploads::megabytes(6));
            route.prefix(chat).group(|route| {
                route.post("/{uid}/messages/{id}/voice", voice::show);
            });
        });
    route
        .get("/research/offer", researches::show)
        .middleware(Throttle::per_minute(120).bucket("research"));
    route
        .post("/research/plan", researches::store)
        .middleware(Timeout::after(3.minutes()))
        .middleware(Throttle::per_minute(20).bucket("outlines"));

    route.get("/folders/{id}/memory", folders::memory);
    route.get("/folders/{id}/files", folders::files);
    route.put("/folders/{id}/files/{uid}", folders::add_file);
    route.delete("/folders/{id}/files/{uid}", folders::remove_file);

    route
        .post("/files", files::store)
        .middleware(LimitUploads::megabytes(55))
        // The time counts while the file comes: 50 MB at 1 Mbit a second take seven minutes.
        .middleware(Timeout::after(10.minutes()))
        .middleware(Throttle::per_minute(120).bucket("uploads"));
    route.get("/files/{uid}", files::show);
    route.patch("/files/{uid}", files::update);
    route.delete("/files/{uid}", files::destroy);

    route.get("/artifacts/{uid}", artifacts::show);
    route.get("/artifacts/{uid}/raw", artifacts::raw);
    route
        .get("/artifacts/{uid}/download", artifacts::download)
        .middleware(Throttle::per_minute(30).bucket("downloads"));
    route.patch("/artifacts/{uid}", artifacts::update);
    route
        .post("/artifacts/{uid}/versions", artifacts::store)
        .middleware(LimitBody::megabytes(5));
    route.delete("/artifacts/{uid}", artifacts::destroy);

    route.put("/loops/{uid}/state", loops::turn);
    route.get("/connections/{uid}/logo", connections::logo);
    route.post("/devices", notices::store_device);
    route.delete("/devices", notices::destroy_device);
}
