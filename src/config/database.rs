use laravel::config::database::{ConnectionConfig, Database};
use laravel::config::{self, Env};

#[config::section]
fn database(env: &Env) -> Database {
    let mut database = Database::from_env(env);

    database
        .add_connection(
            "sqlite",
            ConnectionConfig::new("sqlite://storage/app/database.sqlite?mode=rwc&journal_mode=wal&synchronous=normal")
                // Without it the journal keeps the size of the busiest minute, hundreds of megabytes.
                .initialize("PRAGMA journal_size_limit = 67108864"),
        )
        .apply_env(env);

    database
}
