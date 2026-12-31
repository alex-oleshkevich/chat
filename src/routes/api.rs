use laravel::auth::Authenticate;
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::guards::ClerkTokens;
use crate::http::handlers::{api, choices, connections, consents, notices, picks, skills};
use crate::routes::shared;

pub fn routes(route: &mut Router) {
    route
        .middleware(Throttle::per_minute(600).bucket("api"))
        .middleware(Authenticate::via::<ClerkTokens>())
        .group(|route| {
            shared::routes(route, "/chats");

            route.get("/me", api::me);
            route.put("/picker/{id}", picks::update);
            route.put("/choices/{role}", choices::update);
            route.put("/consent", consents::update);

            route.get("/chats", api::chats);
            route.get("/chats/{uid}", api::chat);

            route.post("/folders", api::store_folder);
            route.put("/folders/{id}", api::update_folder);
            route.delete("/folders/{id}", api::destroy_folder);

            route.get("/library", api::library);

            route.get("/loops", api::loops);
            route.get("/skills", skills::list);
            route.get("/connections", connections::list);

            route.get("/inbox", notices::index);
            route.put("/inbox", notices::read);
            route.put("/inbox/{id}", notices::close);
            route.post("/phones", notices::store_phone);
            route.delete("/phones", notices::destroy_phone);
            route.get("/wishes", api::wishes);
            route.put("/wishes", notices::update_wishes);
        });
}
