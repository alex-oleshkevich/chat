use laravel::auth::Authenticate;
use laravel::http::middleware::{LimitBody, LimitUploads, Throttle, Timeout};
use laravel::prelude::*;

use crate::http::guards::ClerkTokens;
use crate::http::handlers::{
    answers, api, artifacts, chats, choices, comparisons, connections, consents, differences, exports, files, folders,
    forks, loops, messages, notices, picks, researches, screens, search, skills, timezones, voice,
};
use crate::http::handlers::{attention, drafts, queue};

pub fn routes(route: &mut Router) {
    route
        .middleware(Throttle::per_minute(600).bucket("api"))
        .middleware(Authenticate::via::<ClerkTokens>())
        .group(|route| {
            route.get("/me", api::me);
            route.put("/picker/{id}", picks::update);
            route.put("/choices/{role}", choices::update);
            route.put("/consent", consents::update);
            route.put("/timezone", timezones::update);

            route.get("/chats", api::chats);
            route.get("/chats/older", chats::older);
            route.get("/chats/{uid}", api::chat);
            route.patch("/chats/{uid}", chats::update);
            route.delete("/chats/{uid}", chats::destroy);
            route.post("/chats/{uid}/restore", chats::restore);
            route.get("/chats/{uid}/events", chats::events);
            route.get("/chats/{uid}/messages", messages::index);
            route
                .get("/chats/{uid}/search", search::inside)
                .middleware(Throttle::per_minute(240).bucket("search"));
            route.put("/chats/{uid}/messages/{id}/open", messages::open);
            route.get("/chats/{uid}/messages/{id}/sources/{number}", messages::source);
            route
                .get("/chats/{uid}/messages/{id}/download", exports::message)
                .middleware(Throttle::per_minute(30).bucket("downloads"));
            route.put("/chats/{uid}/messages/{id}/steps/{call}", screens::decide);
            route.delete("/chats/{uid}/answer", answers::destroy);
            route.put("/chats/{uid}/comparisons/{id}", comparisons::update);
            route.put("/chats/{uid}/attention", attention::update);
            route.get("/chats/{uid}/queue", queue::index);
            route
                .post("/chats/{uid}/queue", queue::store)
                .middleware(Throttle::per_minute(120).bucket("queue"));
            route.put("/chats/{uid}/queue", queue::update);
            route.delete("/chats/{uid}/queue/{client_id}", queue::destroy);
            route.get("/drafts/{place}", drafts::show);
            route.get("/drafts/{place}/questions/{client_id}", drafts::question);
            route
                .put("/drafts/{place}", drafts::update)
                .middleware(Throttle::per_minute(240).bucket("drafts"));
            route
                .middleware(Throttle::per_minute(60).bucket("answers"))
                .group(|route| {
                    route.post("/chats", chats::store);
                    route.post("/chats/{uid}/messages", messages::store);
                    route.post("/chats/{uid}/messages/{id}/answers", answers::store);
                    route
                        .post("/chats/{uid}/comparisons/{id}/differences", differences::store)
                        .middleware(Timeout::after(3.minutes()));
                });
            route
                .middleware(Throttle::per_minute(10).bucket("forks"))
                .group(|route| {
                    route.post("/chats/{uid}/messages/{id}/forks", forks::store);
                });
            route
                .middleware(Throttle::per_minute(60).bucket("voice"))
                .middleware(Timeout::after(3.minutes()))
                .group(|route| {
                    route
                        .post("/voice", voice::store)
                        .middleware(LimitUploads::megabytes(6));
                    route.post("/chats/{uid}/messages/{id}/voice", voice::show);
                });

            route
                .get("/research/offer", researches::show)
                .middleware(Throttle::per_minute(120).bucket("research"));
            route
                .post("/research/plan", researches::store)
                .middleware(Timeout::after(3.minutes()))
                .middleware(Throttle::per_minute(20).bucket("outlines"));
            route.post("/chats/{uid}/messages/{id}/report", researches::update);

            route.post("/folders", api::store_folder);
            route.put("/folders/{id}", api::update_folder);
            route.delete("/folders/{id}", api::destroy_folder);
            route.get("/folders/{id}/files", folders::files);
            route.put("/folders/{id}/files/{uid}", folders::add_file);
            route.delete("/folders/{id}/files/{uid}", folders::remove_file);
            route.get("/folders/{id}/memory", folders::memory);
            route
                .get("/search", search::index)
                .middleware(Throttle::per_minute(240).bucket("search"));

            route
                .post("/files", files::store)
                .middleware(LimitUploads::megabytes(55))
                // The time counts while the file comes: 50 MB at 1 Mbit a second take seven minutes.
                .middleware(Timeout::after(10.minutes()))
                .middleware(Throttle::per_minute(120).bucket("uploads"));
            route.get("/files/{uid}", files::show);
            route.patch("/files/{uid}", files::update);
            route.delete("/files/{uid}", files::destroy);

            route.get("/library", api::library);
            route.get("/artifacts/{uid}", artifacts::show);
            route.get("/artifacts/{uid}/raw", artifacts::raw);
            route.get("/artifacts/{uid}/download", artifacts::download);
            route.patch("/artifacts/{uid}", artifacts::update);
            route
                .post("/artifacts/{uid}/versions", artifacts::store)
                .middleware(LimitBody::megabytes(5));
            route.delete("/artifacts/{uid}", artifacts::destroy);

            route.get("/loops", api::loops);
            route.put("/loops/{uid}/state", loops::turn);
            route.get("/skills", skills::list);
            route.get("/connections", connections::list);
            route.get("/connections/{uid}/logo", connections::logo);

            route.get("/inbox", notices::index);
            route.put("/inbox", notices::read);
            route.put("/inbox/{id}", notices::close);
            route.post("/devices", notices::store_device);
            route.delete("/devices", notices::destroy_device);
            route.post("/phones", notices::store_phone);
            route.delete("/phones", notices::destroy_phone);
            route.get("/wishes", api::wishes);
            route.put("/wishes", notices::update_wishes);
        });
}
