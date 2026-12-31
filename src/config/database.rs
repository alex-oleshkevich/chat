use laravel::config::database::{ConnectionConfig, Database};
use laravel::config::{self, Env};

#[config::section]
fn database(env: &Env) -> Database {
    let mut database = Database::from_env(env);

    database
        .add_connection(
            "postgres",
            ConnectionConfig::new("postgres://chat:chat@127.0.0.1:54329/chat")
                .initialize("SET lock_timeout = '5s'")
                .initialize("SET idle_in_transaction_session_timeout = '30s'"),
        )
        .apply_env(env);

    database
}
