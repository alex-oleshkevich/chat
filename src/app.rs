use std::time::Duration;

use laravel::foundation::ApplicationBuilder;
use laravel::http::client::Client;
use laravel::http::middleware::ConvertEmptyStringsToNull;
use laravel::prelude::*;
use laravel::validation::PasswordRule;
use laravel::{inertia, model};

use crate::actions::{answers, catalog, charges, loops, meanings, payments, plans, queue, upkeep, videos, voice};
use crate::http::middleware::{HandleInertiaRequests, content_policy, localize};
use crate::models::User;
use crate::routes;

const KEEP_CONNECTIONS: Duration = Duration::from_secs(600);

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<User>>();
        })
        .with_services(|app| {
            app.instance(PasswordRule::min(10));
            // A new connection to a model costs the first word of an answer a noticeable wait.
            app.instance(Client::new().configure_transport(|transport| transport.pool_idle_timeout(KEEP_CONNECTIONS)));
        })
        .with_routing(|routing, _| {
            routing
                .web(routes::web::routes)
                .api(routes::api::routes)
                .api_prefix("/api/v1")
                .health("/up");
        })
        .with_middleware(|middleware, config| {
            // Vite serves scripts from its own port in development.
            if !config.app.debug {
                middleware.append(content_policy);
            }
            // A question may be only files, and what is open beside the chat may have no chosen part.
            middleware.replace(ConvertEmptyStringsToNull::except([
                "content",
                "pointed.title",
                "pointed.name",
            ]));
            middleware.trust_proxies(["*"]).web(|web| {
                web.append(localize).append(inertia::middleware(HandleInertiaRequests));
            });
        })
        .with_ticks(|ticks, _| {
            ticks
                .every(10.seconds(), answers::recover)
                .name("recover-answers")
                .when(|host| host.is_server());
            ticks
                .every(10.seconds(), queue::tick)
                .name("send-queued-questions")
                .when(|host| host.is_server());
            ticks
                .every(10.seconds(), loops::tick)
                .name("run-loops")
                .when(|host| host.is_server());
            ticks
                .every(15.seconds(), videos::collect)
                .name("collect-videos")
                .when(|host| host.is_server());
            ticks
                .every(20.seconds(), meanings::understand)
                .name("understand-texts")
                .when(|host| host.is_server());
            ticks
                .every(1.minutes(), upkeep::prune_journal)
                .name("prune-journal")
                .when(|host| host.is_server());
            ticks
                .every(1.minutes(), plans::warn)
                .name("warn-about-plans")
                .when(|host| host.is_server());
            ticks
                .every(6.hours(), catalog::check_all)
                .name("check-models")
                // The wait counts from the start, and a server that is often released would never reach it.
                .immediately()
                .when(|host| host.is_server());
            ticks
                .every(1.hours(), upkeep::copy_database)
                .name("copy-database")
                .when(|host| host.is_server());
            ticks
                .every(1.hours(), upkeep::empty_trash)
                .name("empty-trash")
                .when(|host| host.is_server());
            ticks
                .every(1.hours(), voice::forget_old)
                .name("forget-old-speech")
                .when(|host| host.is_server());
            ticks
                .every(1.minutes(), upkeep::forget_temporary)
                .name("forget-temporary-chats")
                .when(|host| host.is_server());
            ticks
                .every(10.minutes(), charges::release_abandoned)
                .name("release-abandoned")
                .when(|host| host.is_server());
            ticks
                .every(1.hours(), payments::end_abandoned)
                .name("end-abandoned-plans")
                .when(|host| host.is_server());
            ticks
                .every(1.hours(), payments::close_finished)
                .name("close-finished-plans")
                .when(|host| host.is_server());
            ticks
                .every(1.minutes(), crate::actions::computers::stop_abandoned)
                .name("stop-abandoned-computers")
                .when(|host| host.is_server());
            ticks
                .every(1.hours(), crate::actions::computers::remove_closed)
                .name("remove-closed-computers")
                .when(|host| host.is_server());
        })
}

pub fn create() -> Application {
    configure().create()
}
