use laravel::Application;
use laravel::foundation::ApplicationBuilder;

/// Create a fresh application for tests, reading `.env.testing` or `.env` with the overrides below.
pub fn create() -> Application {
    configure().create()
}

pub fn configure() -> ApplicationBuilder {
    crate::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_envs([
            ("APP_ENV", "testing"),
            ("APP_DEBUG", "true"),
            ("BCRYPT_ROUNDS", "4"),
            ("BEPAID_PUBLIC_KEY", ""),
            ("BEPAID_SECRET_KEY", ""),
            ("BEPAID_SHOP_ID", ""),
            ("BEPAID_TEST", "true"),
            ("BROADCAST_CONNECTION", "discard"),
            ("CACHE_STORE", "memory"),
            ("CLERK_PUBLISHABLE_KEY", "pk_test_Y2xlcmsudGVzdCQ="),
            ("CLERK_SECRET_KEY", "sk_test_secret"),
            ("CLERK_WEBHOOK_SECRET", "whsec_c2VjcmV0"),
            ("DB_CONNECTION", "sqlite"),
            ("FEATURE_STORE", "memory"),
            ("INERTIA_SSR", "false"),
            ("COMPARISON_PATIENCE", "3"),
            ("COMPANY_NAME", "Cups Ltd"),
            ("COMPANY_ADDRESS", "1 Clay street"),
            ("COMPANY_EMAIL", "help@cups.test"),
            ("MAIL_MAILER", "log"),
            ("OTEL_SDK_DISABLED", "true"),
            ("PADDLE_API_KEY", "pdl_sdbx_apikey_test"),
            ("PADDLE_CLIENT_TOKEN", "test_token"),
            ("PADDLE_WEBHOOK_SECRET", "pdl_ntfset_secret"),
            ("PAYMENTS", "paddle"),
            ("QUEUE_CONNECTION", "sync"),
            ("SEARCH_ENGINE", "database"),
            ("SESSION_DRIVER", "memory"),
            ("SMS_SENDER", "log"),
            ("WORKFLOW_STORE", "memory"),
        ])
        .with_config(|config, _| {
            // laravel-rust before 0.7 hands over a test database while the last test still closes it: wait for its lock.
            if let Some(sqlite) = config.database.connections.get_mut("sqlite") {
                *sqlite = sqlite.clone().initialize("BEGIN IMMEDIATE").initialize("COMMIT");
            }
        })
        .refresh_database()
}
