use laravel::db::{self, Transaction};
use tokio::sync::Mutex;

/// Any number will do, as long as everything that decides takes the same one.
const KEY: i64 = 1;

/// The line of one application. Without it everyone who waits for the lock of the database holds a connection of the
/// pool, and the text of answers waits behind them.
#[derive(Default)]
pub struct Turns(Mutex<()>);

tokio::task_local! {
    static TAKEN: ();
}

/// A transaction that decides something from what it reads: these run one at a time. A call inside another one joins it.
pub async fn write<T>(work: impl AsyncFnOnce(&mut Transaction<'_>) -> laravel::Result<T>) -> laravel::Result<T> {
    if TAKEN.try_with(|()| ()).is_ok() {
        return db::transaction(work).await;
    }
    let turns = laravel::resolve::<Turns>().await?;
    let line = turns.0.lock().await;

    db::transaction(async move |tx| {
        // Freed before the commit, so that what runs after it may take a turn of its own...
        let _line = line;
        db::query!(tx, "SELECT pg_advisory_xact_lock({KEY})")
            .statement()
            .await?;

        TAKEN.scope((), work(tx)).await
    })
    .await
}
