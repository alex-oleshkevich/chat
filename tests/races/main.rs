//! What two requests at once may do. The other tests have one connection, so they cannot show it: here the application is
//! built as it runs, with a pool of ten, on a database of its own.

use std::sync::Arc;
use std::time::Duration;

use app::support::turn;
use laravel::db;
use laravel::foundation::Application;

const DATABASE: &str = "chat_races";

fn url() -> String {
    std::env::var("DATABASE_URL").unwrap_or_else(|_| "postgres://chat:chat@127.0.0.1:54329/chat".to_owned())
}

fn application(url: &str) -> Arc<Application> {
    Arc::new(
        app::configure()
            .with_envs([
                ("APP_ENV", "testing"),
                ("DB_CONNECTION", "postgres"),
                ("DATABASE_URL", url),
            ])
            .create(),
    )
}

async fn fresh_database() -> laravel::Result<String> {
    let base = url();
    application(&base)
        .scope(async || {
            db::query!("DROP DATABASE IF EXISTS chat_races WITH (FORCE)")
                .unprepared()
                .await?;
            db::query!("CREATE DATABASE chat_races").unprepared().await
        })
        .await?;

    let (server, _) = base.rsplit_once('/').expect("DATABASE_URL names a database");
    let url = format!("{server}/{DATABASE}");
    application(&url).scope(async || db::migrate().await).await?;

    Ok(url)
}

/// Takes the last free answer when there is one, with time between the look and the change for another to look too.
async fn take() -> laravel::Result<bool> {
    turn::write(async |_| {
        let left = db::query!("SELECT free_answers FROM platform")
            .scalar::<i64>()
            .await?
            .unwrap_or(0);
        if left < 1 {
            return Ok(false);
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
        turn::write(async |_| {
            db::query!("UPDATE platform SET free_answers = {left} - 1")
                .update()
                .await
        })
        .await?;

        Ok(true)
    })
    .await
}

#[tokio::test]
async fn one_of_many_at_once_takes_the_last_one() -> laravel::Result<()> {
    let url = fresh_database().await?;
    // Two applications on one database: the line of one does not hold the other back, the lock of the database does.
    let applications = [application(&url), application(&url)];

    for _ in 0..20 {
        applications[0]
            .scope(async || db::query!("UPDATE platform SET free_answers = 1").update().await)
            .await?;

        let asked: Vec<_> = (0..16)
            .map(|number| {
                let application = Arc::clone(&applications[number % 2]);
                tokio::spawn(async move { application.scope(take).await })
            })
            .collect();
        let mut taken = 0;
        for one in asked {
            taken += u32::from(one.await??);
        }

        assert_eq!(taken, 1);
    }

    Ok(())
}
