//! What two requests at once may do. The other tests have one connection, so they cannot show it: here the application is
//! built as it runs, with a pool of ten, and twice, because only the database stands between two processes.

#[path = "../feature/support/mod.rs"]
mod support;

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use app::actions::answers::{self, Terms};
use app::actions::cadence::{Cadence, Every};
use app::actions::charges::{self, Work};
use app::actions::files::{self, Origin};
use app::actions::loops::{self, Loop, Plan};
use app::actions::{chats, free, plans};
use app::models::{AiModel, Seat, User};
use app::support::turn;
use futures_util::future::join_all;
use laravel::foundation::Application;
use laravel::{db, storage};
use tokio::sync::{Barrier, Mutex, MutexGuard};

use crate::support::{connect_model, free_model, person};

const DATABASE: &str = "chat_races";
const TIMES: i64 = 20;

/// The tests share one database, and each begins with an empty one.
static ALONE: Mutex<()> = Mutex::const_new(());

fn url() -> String {
    std::env::var("DATABASE_URL").unwrap_or_else(|_| "postgres://chat:chat@127.0.0.1:54329/chat".to_owned())
}

fn application(url: &str) -> Arc<Application> {
    Arc::new(
        app::configure()
            .with_envs([
                ("APP_ENV", "testing"),
                ("BROADCAST_CONNECTION", "discard"),
                ("CACHE_STORE", "memory"),
                ("DB_CONNECTION", "postgres"),
                ("DATABASE_URL", url),
                ("MAIL_MAILER", "log"),
                ("OTEL_SDK_DISABLED", "true"),
                ("QUEUE_CONNECTION", "sync"),
                ("SESSION_DRIVER", "memory"),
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

struct Races {
    applications: [Arc<Application>; 2],
    _alone: MutexGuard<'static, ()>,
}

impl Races {
    async fn new() -> laravel::Result<Self> {
        let alone = ALONE.lock().await;
        let url = fresh_database().await?;

        Ok(Self {
            applications: [application(&url), application(&url)],
            _alone: alone,
        })
    }

    async fn first<T>(&self, work: impl AsyncFnOnce() -> T) -> T {
        self.applications[0].scope(work).await
    }

    async fn second<T>(&self, work: impl AsyncFnOnce() -> T) -> T {
        self.applications[1].scope(work).await
    }

    /// The status of each of these calls, sorted, with 200 for those that passed. All of them start together, and the two
    /// applications share them.
    async fn at_once<T>(&self, calls: usize, work: impl AsyncFn(usize) -> laravel::Result<T>) -> Vec<u16> {
        let start = Barrier::new(calls);
        let (start, work) = (&start, &work);
        let ended = join_all((0..calls).map(|number| {
            self.applications[number % 2].scope(async move || {
                start.wait().await;

                work(number).await
            })
        }))
        .await;

        let mut statuses: Vec<u16> = ended
            .iter()
            .map(|one| one.as_ref().map_or_else(|error| error.status().as_u16(), |_| 200))
            .collect();
        statuses.sort_unstable();

        statuses
    }
}

/// One call passed and the others were refused so.
fn one_of(calls: usize, refusal: u16) -> Vec<u16> {
    let mut statuses = vec![refusal; calls];
    statuses[0] = 200;

    statuses
}

/// Takes the last free answer when there is one, with time between the look and the change for another to look too.
async fn take() -> laravel::Result<()> {
    turn::write(async |_| {
        let left = db::query!("SELECT free_answers FROM platform")
            .scalar::<i64>()
            .await?
            .unwrap_or(0);
        laravel::abort_if(left < 1, 402)?;
        tokio::time::sleep(Duration::from_millis(20)).await;

        turn::write(async |_| {
            db::query!("UPDATE platform SET free_answers = {left} - 1")
                .update()
                .await
        })
        .await?;

        Ok(())
    })
    .await
}

#[tokio::test]
async fn one_of_many_at_once_takes_the_last_one() -> laravel::Result<()> {
    let races = Races::new().await?;

    for _ in 0..TIMES {
        races
            .first(async || db::query!("UPDATE platform SET free_answers = 1").update().await)
            .await?;

        assert_eq!(races.at_once(16, async |_| take().await).await, one_of(16, 402));
    }

    Ok(())
}

async fn hold_picture(user: &User, seat: &Seat, model: &AiModel, nano: i64) -> laravel::Result<()> {
    let work = Work {
        user,
        seat,
        chat_id: None,
        message_id: None,
        origin: "tool",
        kind: "image",
    };

    charges::hold(&work, model, nano).await.map(drop)
}

#[tokio::test]
async fn requests_at_once_cannot_spend_more_than_a_person_has() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (user, seat, model) = races
        .first(async || {
            let user = person("ann@example.com").await;
            connect_model().await;
            db::query!("UPDATE platform SET trial_nano = 100000000")
                .update()
                .await?;
            db::query!("UPDATE markups SET permille = 1000").update().await?;

            Ok::<_, laravel::Error>((user.clone(), Seat::of(&user).await?, AiModel::pick(None).await?))
        })
        .await?;

    for _ in 0..TIMES {
        races
            .first(async || db::query!("DELETE FROM usage_calls").delete().await)
            .await?;

        let ended = races
            .at_once(8, async |_| hold_picture(&user, &seat, &model, 60_000_000).await)
            .await;
        assert_eq!(ended, one_of(8, 402));
    }

    Ok(())
}

#[tokio::test]
async fn people_at_once_cannot_spend_more_than_the_service_has_for_a_day() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (people, model) = races
        .first(async || {
            connect_model().await;
            db::query!("UPDATE platform SET day_limit_nano = 100").update().await?;
            let plan = plans::find(1).await?;
            let mut people = Vec::new();
            for number in 0..8 {
                let user = person(&format!("person{number}@example.com")).await;
                // People without a plan share only half of the day.
                plans::give(user.id, &plan).await?;
                let seat = Seat::of(&user).await?;
                people.push((user, seat));
            }

            Ok::<_, laravel::Error>((people, AiModel::pick(None).await?))
        })
        .await?;

    for _ in 0..TIMES {
        races
            .first(async || db::query!("DELETE FROM usage_calls").delete().await)
            .await?;

        let ended = races
            .at_once(8, async |number| {
                let (user, seat) = &people[number];

                hold_picture(user, seat, &model, 60).await
            })
            .await;
        assert_eq!(ended, one_of(8, 409));
    }

    Ok(())
}

/// A chat with a question that nobody answers yet.
async fn asked(user: &User, seat: &Seat, client_id: &str) -> laravel::Result<(i64, i64)> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let chat_id = db::query!(
        "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, created_at, updated_at)
         VALUES ({client_id}, {workspace_id}, {user_id}, {client_id}, 'Cups', 1, 1) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .unwrap();

    Ok((chat_id, chats::ask(user_id, chat_id, None, client_id, "slow").await?))
}

async fn answer_for_free(
    user: User,
    seat: Seat,
    model: AiModel,
    (chat_id, question_id): (i64, i64),
) -> laravel::Result<()> {
    answers::launch(async move {
        turn::write(async |_| {
            let terms = Terms {
                free: true,
                ..Terms::chat(false)
            };
            let run = answers::begin(&user, &seat, chat_id, question_id, model, terms).await?;

            Ok(((), Some(run)))
        })
        .await
    })
    .await
}

#[tokio::test]
async fn the_last_free_answer_is_given_once() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (user, seat, model) = races
        .first(async || {
            let user = person("ann@example.com").await;
            connect_model().await;
            let gift = free_model("gift").await;
            db::query!("INSERT INTO model_roles (role, model_id) VALUES ('free', {gift})")
                .insert()
                .await?;
            db::query!("UPDATE platform SET trial_nano = 0").update().await?;
            free::agree(user.id, true).await?;

            Ok::<_, laravel::Error>((user.clone(), Seat::of(&user).await?, AiModel::pick(None).await?))
        })
        .await?;

    for round in 1..=TIMES {
        let questions = races
            .first(async || {
                // Each round before this one has taken one answer.
                db::query!("UPDATE platform SET free_answers = {round}")
                    .update()
                    .await?;

                Ok::<_, laravel::Error>([
                    asked(&user, &seat, &format!("one-{round}")).await?,
                    asked(&user, &seat, &format!("two-{round}")).await?,
                ])
            })
            .await?;

        let ended = races
            .at_once(2, async |number| {
                answer_for_free(user.clone(), seat.clone(), model.clone(), questions[number]).await
            })
            .await;
        assert_eq!(ended, one_of(2, 402));
    }

    Ok(())
}

async fn plan(user: &User, seat: &Seat, on: bool) -> laravel::Result<Loop> {
    let plan = Plan {
        title: "Prices".to_owned(),
        prompt: "slow".to_owned(),
        model_id: None,
        web: false,
        cadence: Cadence {
            every: Every::Day,
            time: "09:00".to_owned(),
            weekdays: Vec::new(),
            month_day: 1,
        },
        timezone: "Europe/Warsaw".to_owned(),
        only_changes: false,
        on,
        strange: false,
        from_chat: None,
        skill_id: None,
        filled: BTreeMap::new(),
        files: BTreeMap::new(),
    };
    let uid = loops::create(user, seat, plan).await?;

    loops::find(user, &uid).await
}

#[tokio::test]
async fn a_plan_with_one_task_lets_one_of_two_be_turned_on() -> laravel::Result<()> {
    let races = Races::new().await?;
    let tasks = races
        .first(async || {
            let user = person("ann@example.com").await;
            let seat = Seat::of(&user).await?;
            db::query!("UPDATE platform SET trial_loops = 1").update().await?;

            Ok::<_, laravel::Error>([plan(&user, &seat, false).await?, plan(&user, &seat, false).await?])
        })
        .await?;

    for _ in 0..TIMES {
        races
            .first(async || db::query!("UPDATE loops SET state = 'paused'").update().await)
            .await?;

        let ended = races
            .at_once(2, async |number| loops::turn(&tasks[number], true).await)
            .await;
        assert_eq!(ended, one_of(2, 402));
    }

    Ok(())
}

#[tokio::test]
async fn two_files_do_not_fit_into_the_room_for_one() -> laravel::Result<()> {
    let races = Races::new().await?;
    let _disks = [
        races.first(async || storage::fake("local")).await?,
        races.second(async || storage::fake("local")).await?,
    ];
    let (user, seat) = races
        .first(async || {
            let user = person("ann@example.com").await;
            db::query!("UPDATE platform SET trial_files_bytes = 5").update().await?;

            Ok::<_, laravel::Error>((user.clone(), Seat::of(&user).await?))
        })
        .await?;

    for _ in 0..TIMES {
        races
            .first(async || db::query!("DELETE FROM files").delete().await)
            .await?;

        let ended = races
            .at_once(2, async |_| {
                files::store(&user, &seat, "cups.txt", None, b"cups".to_vec(), Origin::default()).await
            })
            .await;
        assert_eq!(ended, one_of(2, 402));
        let kept = races
            .first(async || db::query!("SELECT count(*) FROM files").scalar::<i64>().await)
            .await?;
        assert_eq!(kept, Some(1));
    }

    Ok(())
}

#[tokio::test]
async fn the_clock_and_a_person_start_one_run() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (user, seat) = races
        .first(async || {
            let user = person("ann@example.com").await;
            connect_model().await;
            db::query!("UPDATE platform SET trial_nano = 1000000000000, day_limit_nano = 10000000000000")
                .update()
                .await?;

            Ok::<_, laravel::Error>((user.clone(), Seat::of(&user).await?))
        })
        .await?;

    for _ in 0..TIMES {
        let task = races
            .first(async || {
                db::query!("UPDATE loops SET state = 'paused'").update().await?;
                let task = plan(&user, &seat, true).await?;
                let id = task.id;
                db::query!("UPDATE loops SET next_at = 1 WHERE id = {id}")
                    .update()
                    .await?;

                Ok::<_, laravel::Error>(task)
            })
            .await?;

        let ended = races
            .at_once(2, async |number| {
                if number == 0 {
                    loops::tick().await
                } else {
                    loops::run_now(&task, false).await.map(drop)
                }
            })
            .await;
        // The person is led to the run of the clock, or told about it while it has no chat yet.
        assert!(ended == [200, 200] || ended == [200, 409], "{ended:?}");

        let id = task.id;
        let runs = races
            .first(async || {
                db::query!("SELECT status FROM loop_runs WHERE loop_id = {id}")
                    .select_as::<String>()
                    .await
            })
            .await?;
        assert_eq!(runs, ["running"]);
    }

    Ok(())
}

/// The newest answer of the only task, once it has its first word.
async fn answering() -> laravel::Result<i64> {
    for _ in 0..500 {
        let answer = db::query!(
            "SELECT m.id FROM loop_runs r JOIN messages m ON m.id = r.message_id
             WHERE m.status = 'streaming' AND m.content <> ''"
        )
        .scalar::<i64>()
        .await?;
        if let Some(answer) = answer {
            return Ok(answer);
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    panic!("the run never began to answer");
}

/// The second application stands for the server after the restart: it does not know the answers of the first one.
#[tokio::test]
async fn a_run_cut_by_a_restart_goes_on_with_what_is_left() -> laravel::Result<()> {
    const MILLION: i64 = 1_000_000;
    let races = Races::new().await?;
    let cut = races
        .first(async || {
            let user = person("ann@example.com").await;
            connect_model().await;
            // Without tools the first request may take the whole run.
            db::query!("UPDATE ai_models SET uses_tools = false").update().await?;
            plan(&user, &Seat::of(&user).await?, true).await?;
            db::query!("UPDATE loops SET next_at = 1, run_limit_nano = 100 * {MILLION}")
                .update()
                .await?;
            loops::tick().await?;

            answering().await
        })
        .await?;

    races
        .second(async || {
            db::query!("UPDATE messages SET created_at = 1 WHERE id = {cut}")
                .update()
                .await?;
            answers::recover(laravel::resolve().await?).await?;
            db::query!(
                "UPDATE usage_calls SET status = 'settled', cost_nano = 40 * {MILLION} WHERE message_id = {cut}"
            )
            .update()
            .await?;
            loops::tick().await?;

            let again = answering().await?;
            assert_ne!(again, cut);
            let held = db::query!("SELECT hold_nano FROM usage_calls WHERE message_id = {again}")
                .scalar::<i64>()
                .await?
                .unwrap();
            assert!(held > 50 * MILLION && held <= 60 * MILLION, "{held}");

            db::query!("UPDATE loops SET run_limit_nano = 1000 * {MILLION}, month_limit_nano = 110 * {MILLION}")
                .update()
                .await?;
            assert_eq!(loops::left_in_run(again).await?, Some(70 * MILLION - held));

            Ok(())
        })
        .await
}
