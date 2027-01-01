use laravel::config::database::{ConnectionConfig, Database};
use laravel::config::{self, Env};

#[config::section]
fn database(env: &Env) -> Database {
    let mut database = Database::from_env(env);

    // A test keeps one transaction open from its first query to its last.
    let idle = if env.get::<String>("APP_ENV").as_deref() == Some("testing") {
        "SET idle_in_transaction_session_timeout = 0"
    } else {
        "SET idle_in_transaction_session_timeout = '30s'"
    };
    // The site runs on Postgres only, whatever settings of an older time say.
    database.default = "postgres".to_owned();
    database
        .add_connection(
            "postgres",
            ConnectionConfig::new("postgres://chat:chat@127.0.0.1:54329/chat")
                .initialize("SET lock_timeout = '5s'")
                .initialize(idle),
        )
        .apply_env(env);

    database
}
