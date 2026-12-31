use laravel::config::database::{ConnectionConfig, Database};
use laravel::config::{self, Env};

#[config::section]
fn database(env: &Env) -> Database {
    let mut database = Database::from_env(env);

    // A test keeps one transaction open from its first query to its last.
    let idle = if env.get::<String>("APP_ENV").as_deref() == Some("testing") {
        "0"
    } else {
        "30s"
    };
    database
        .add_connection(
            "postgres",
            ConnectionConfig::new("postgres://chat:chat@127.0.0.1:54329/chat")
                .initialize("SET lock_timeout = '5s'")
                .initialize(format!("SET idle_in_transaction_session_timeout = '{idle}'")),
        )
        .apply_env(env);

    database
}
