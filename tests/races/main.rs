//! What two requests at once may do. The other tests have one connection, so they cannot show it: here the application is
//! built as it runs, with a pool of ten, and twice, because only the database stands between two processes.

#[path = "../feature/support/mod.rs"]
mod support;

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use app::actions::answers::{self, Terms};
use app::actions::cadence::{Cadence, Every};
use app::actions::charges::{self, Work};
use app::actions::drafts::{self, Place};
use app::actions::files::{self, Origin};
use app::actions::loops::{self, Loop, Plan};
use app::actions::{accounts, chats, forks, free, plans};
use app::models::{AiModel, Seat, User};
use app::support::turn;
use futures_util::future::join_all;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use laravel::{db, storage};
use serde_json::Value;
use tokio::sync::{Barrier, Mutex, MutexGuard};

use crate::support::{connect_model, counted, free_model, person, settled, start_chat};

const DATABASE: &str = "chat_races";
const TIMES: i64 = 20;
/// The two applications stand for one site, so they have one key.
const KEY: &str = "base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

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
                ("APP_DEBUG", "true"),
                ("APP_KEY", KEY),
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

    /// What the two applications answer to these requests when all of them come together.
    async fn requests(
        &self,
        calls: usize,
        send: impl AsyncFn(usize, &Application) -> TestResponse,
    ) -> Vec<TestResponse> {
        let start = Barrier::new(calls);
        let (start, send) = (&start, &send);

        join_all((0..calls).map(async |number| {
            start.wait().await;

            send(number, &self.applications[number % 2]).await
        }))
        .await
    }

    /// How many deadlocks the database has seen. A connection tells its own ones when it ends, so all of them end.
    async fn deadlocks(&self) -> laravel::Result<i64> {
        application(&url())
            .scope(async || {
                db::query!(
                    "SELECT count(pg_terminate_backend(pid, 5000)) FROM pg_stat_activity WHERE datname = {DATABASE}"
                )
                .scalar::<i64>()
                .await?;
                let seen = db::query!("SELECT deadlocks FROM pg_stat_database WHERE datname = {DATABASE}")
                    .scalar::<i64>()
                    .await?;

                Ok(seen.unwrap_or(0))
            })
            .await
    }
}

fn statuses(answers: &[TestResponse]) -> Vec<u16> {
    let mut statuses: Vec<u16> = answers.iter().map(|answer| answer.status().as_u16()).collect();
    statuses.sort_unstable();

    statuses
}

/// Money for everything the tests ask.
async fn enough_money() -> laravel::Result<()> {
    db::query!("UPDATE platform SET trial_nano = 1000000000000000, day_limit_nano = 10000000000000000")
        .update()
        .await?;

    Ok(())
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
                // Only so many tasks run at once, and the ones before this still do.
                db::query!("UPDATE loop_runs SET status = 'done'").update().await?;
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

/// An empty chat with this name.
async fn empty_chat(user: &User, seat: &Seat, uid: &str) -> laravel::Result<i64> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);
    let id = db::query!(
        "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, created_at, updated_at)
         VALUES ({uid}, {workspace_id}, {user_id}, {uid}, 'Cups', 1, 1) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .unwrap();

    Ok(id)
}

async fn say(app: &Application, user: &User, uid: &str, client_id: &str, calls_ai: bool) -> TestResponse {
    app.post(format!("/c/{uid}/messages"))
        .acting_as(user)
        .json(json!({ "client_id": client_id, "content": "slow", "calls_ai": calls_ai }))
        .await
}

/// How many messages of people the chat has, and how many of them stand under no other.
async fn line_of(chat_id: i64) -> laravel::Result<(i64, i64)> {
    let line = db::query!(
        "SELECT count(*), count(*) FILTER (WHERE parent_id IS NULL) FROM messages WHERE chat_id = {chat_id} AND role = 'user'"
    )
    .select_one_as()
    .await?;

    Ok(line.unwrap())
}

#[tokio::test]
async fn questions_at_once_stand_in_one_line() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (ann, bob, seat) = races
        .first(async || {
            let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
            connect_model().await;
            enough_money().await?;
            let seat = Seat::of(&ann).await?;

            Ok::<_, laravel::Error>((ann, bob, seat))
        })
        .await?;

    for round in 0..TIMES {
        let [asked, room, twice] = ["asked", "room", "twice"].map(|name| format!("{name}-{round}"));
        let ids = races
            .first(async || {
                let ids = [
                    empty_chat(&ann, &seat, &asked).await?,
                    empty_chat(&ann, &seat, &room).await?,
                    empty_chat(&ann, &seat, &twice).await?,
                ];
                let (room_id, bob_id) = (ids[1], bob.id);
                db::query!("INSERT INTO chat_members (chat_id, user_id, role, created_at) VALUES ({room_id}, {bob_id}, 'writer', 1)")
                    .insert()
                    .await?;

                Ok::<_, laravel::Error>(ids)
            })
            .await?;

        // Two questions: one is answered, the other has to wait.
        let ended = races
            .requests(2, async |number, app| {
                say(app, &ann, &asked, &format!("client-{number}"), true).await
            })
            .await;
        assert_eq!(statuses(&ended), [204, 409]);
        // Words of two people: the second ones stand under the first.
        let ended = races
            .requests(2, async |number, app| {
                say(app, [&ann, &bob][number], &room, &format!("client-{number}"), false).await
            })
            .await;
        assert_eq!(statuses(&ended), [204, 204]);
        // One question sent twice.
        let ended = races
            .requests(2, async |_, app| say(app, &ann, &twice, "client-same", true).await)
            .await;
        assert_eq!(statuses(&ended), [204, 204]);

        let lines = races
            .first(async || {
                Ok::<_, laravel::Error>([line_of(ids[0]).await?, line_of(ids[1]).await?, line_of(ids[2]).await?])
            })
            .await?;
        assert_eq!(lines, [(1, 1), (2, 1), (1, 1)]);
    }

    Ok(())
}

#[tokio::test]
async fn a_chat_begun_twice_is_one_chat() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (user, seat, model) = races
        .first(async || {
            let user = person("ann@example.com").await;
            connect_model().await;
            enough_money().await?;

            Ok::<_, laravel::Error>((user.clone(), Seat::of(&user).await?, AiModel::pick(None).await?))
        })
        .await?;
    let first = &races.applications[0];
    let uid = start_chat(first, &user, "What is new?").await;
    let answer_id = settled(first, &user, &uid).await[1]["id"].as_i64().unwrap();
    let chat = races.first(async || chats::find(&user, &seat, &uid).await).await?;

    for round in 0..TIMES {
        let [asked, forked] = ["asked", "forked"].map(|name| format!("client-{name}-{round}"));

        let begun = races
            .requests(2, async |_, app| {
                app.post("/chats")
                    .acting_as(&user)
                    .json(json!({ "client_id": asked, "content": "slow", "model_id": model.id }))
                    .await
            })
            .await;
        assert_eq!(statuses(&begun), [200, 200]);
        let [one, two]: [Value; 2] = [begun[0].json(), begun[1].json()];
        assert_eq!(one["uid"], two["uid"]);

        let (one, two) = tokio::join!(
            races.first(async || forks::copy(&user, &chat, answer_id, &forked).await),
            races.second(async || forks::copy(&user, &chat, answer_id, &forked).await),
        );
        assert_eq!(one?, two?);
    }

    let begun = races
        .first(async || db::query!("SELECT count(*) FROM chats").scalar::<i64>().await)
        .await?;
    assert_eq!(begun, Some(1 + 2 * TIMES));

    Ok(())
}

#[tokio::test]
async fn two_devices_begin_one_draft() -> laravel::Result<()> {
    let races = Races::new().await?;
    let user = races.first(async || person("ann@example.com").await).await;

    for _ in 0..TIMES {
        let write = async |words: &str| {
            let place = Place::find(&user, "new:0").await?;

            drafts::write(user.id, place, words, 0).await
        };
        let (one, two) = tokio::join!(
            races.first(async || write("from the phone").await),
            races.second(async || write("from the desk").await),
        );
        let (one, two) = (one?, two?);
        assert_eq!((&one.content, one.version), (&two.content, two.version));

        let kept = races
            .first(async || db::query!("DELETE FROM drafts").delete().await)
            .await?;
        assert_eq!(kept, 1);
    }

    Ok(())
}

/// The text of the answer as the page shows it, and the event the page goes on from.
async fn opened(app: &Application, user: &User, uid: &str) -> (String, i64) {
    let page: Value = app
        .get(format!("/c/{uid}/messages"))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    (
        page["messages"][1]["content"].as_str().unwrap().to_owned(),
        page["cursor"].as_i64().unwrap(),
    )
}

#[tokio::test]
async fn a_page_opened_during_an_answer_goes_on_from_its_words() -> laravel::Result<()> {
    let races = Races::new().await?;
    let user = races
        .first(async || {
            connect_model().await;

            person("ann@example.com").await
        })
        .await;
    let [first, second] = &races.applications;
    let uid = start_chat(first, &user, "word by word").await;

    let mut pages = Vec::new();
    for _ in 0..50 {
        pages.push(opened(second, &user, &uid).await);
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    let messages = settled(first, &user, &uid).await;
    assert_eq!(messages[1]["content"], counted());

    let mut lengths: Vec<usize> = pages.iter().map(|(text, _)| text.len()).collect();
    lengths.dedup();
    assert!(lengths.len() > 10, "the pages did not see the answer grow: {lengths:?}");
    for (text, cursor) in pages {
        let rest = races
            .first(async || {
                db::query!(
                    "SELECT coalesce(string_agg(e.payload::json ->> 'text', '' ORDER BY e.seq), '') FROM chat_events e
                     JOIN chats c ON c.id = e.chat_id
                     WHERE c.uid = {uid} AND e.seq > {cursor} AND e.payload::json ->> 'type' = 'delta'"
                )
                .scalar::<String>()
                .await
            })
            .await?;
        assert_eq!(text + &rest.unwrap(), counted());
    }

    Ok(())
}

#[tokio::test]
async fn words_and_pages_do_not_wait_for_a_decision() -> laravel::Result<()> {
    let races = Races::new().await?;
    let user = races
        .first(async || {
            connect_model().await;

            person("ann@example.com").await
        })
        .await;
    let [first, _] = &races.applications;
    let uid = start_chat(first, &user, "word by word").await;
    while opened(first, &user, &uid).await.0.is_empty() {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }

    let held = Barrier::new(3);
    let hold = races.second(async || {
        turn::write(async |_| {
            held.wait().await;
            tokio::time::sleep(Duration::from_millis(1500)).await;

            Ok(Instant::now())
        })
        .await
    });
    // More of them than the pool has connections.
    let wait = async {
        held.wait().await;

        races
            .first(async || join_all((0..20).map(|_| turn::write(async |_| Ok(())))).await)
            .await
            .into_iter()
            .collect::<laravel::Result<Vec<()>>>()
    };
    let read = async {
        held.wait().await;
        let mut lengths = Vec::new();
        for _ in 0..5 {
            tokio::time::sleep(Duration::from_millis(200)).await;
            lengths.push(opened(first, &user, &uid).await.0.len());
        }

        (lengths, Instant::now())
    };
    let (freed, waited, (lengths, read)) = tokio::join!(hold, wait, read);
    waited?;

    assert!(read < freed?, "the pages waited for the decision");
    assert!(lengths.is_sorted_by(|before, after| before < after), "{lengths:?}");
    assert_eq!(settled(first, &user, &uid).await[1]["content"], counted());

    Ok(())
}

#[tokio::test]
async fn an_answer_outlives_a_lock_held_longer_than_it_may_wait() -> laravel::Result<()> {
    let races = Races::new().await?;
    let user = races
        .first(async || {
            connect_model().await;

            person("ann@example.com").await
        })
        .await;
    let [first, _] = &races.applications;
    let uid = start_chat(first, &user, "word by word").await;
    while opened(first, &user, &uid).await.0.is_empty() {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }

    races
        .second(async || {
            db::transaction(async |_| {
                db::query!("UPDATE chats SET title = title WHERE uid = {uid}")
                    .update()
                    .await?;
                tokio::time::sleep(Duration::from_secs(7)).await;

                Ok(())
            })
            .await
        })
        .await?;

    let answer = settled(first, &user, &uid).await.swap_remove(1);
    assert_eq!(
        (&answer["status"], &answer["content"]),
        (&json!("done"), &json!(counted()))
    );

    Ok(())
}

#[tokio::test]
async fn nothing_waits_for_each_other_forever() -> laravel::Result<()> {
    let races = Races::new().await?;
    let (user, seat) = races
        .first(async || {
            let user = person("ann@example.com").await;
            connect_model().await;
            enough_money().await?;
            let seat = Seat::of(&user).await?;
            plan(&user, &seat, true).await?;

            Ok::<_, laravel::Error>((user, seat))
        })
        .await?;

    for round in 0..TIMES {
        let (folder_id, leaver) = races
            .first(async || {
                let (user_id, workspace_id) = (user.id, seat.workspace_id);
                let folder_id = db::query!(
                    "INSERT INTO folders (user_id, workspace_id, name, created_at) VALUES ({user_id}, {workspace_id}, 'Shop', 1) RETURNING id"
                )
                .insert_returning_id()
                .await?
                .unwrap();
                let place = Place::find(&user, &format!("new:{folder_id}")).await?;
                drafts::write(user_id, place, &format!("Half a question {round}"), 0).await?;
                db::query!("UPDATE loops SET next_at = 1 + {round}").update().await?;

                Ok::<_, laravel::Error>((folder_id, person(&format!("leaver{round}@example.com")).await))
            })
            .await?;
        let uids = [
            start_chat(&races.applications[0], &user, &format!("word by word {round}")).await,
            start_chat(&races.applications[1], &leaver, "word by word").await,
        ];
        tokio::time::sleep(Duration::from_millis(100)).await;

        let ended = races
            .requests(4, async |number, app| match number {
                0 => app.delete(format!("/c/{}/answer", uids[0])).acting_as(&user).await,
                1 => app.delete(format!("/folders/{folder_id}")).acting_as(&user).await,
                2 => app.get(format!("/c/{}/messages", uids[1])).acting_as(&leaver).await,
                _ => {
                    let (ticked, closed) = tokio::join!(
                        races.first(async || loops::tick().await),
                        races.second(async || accounts::close(leaver.clone()).await),
                    );
                    ticked.unwrap();
                    closed.unwrap();

                    app.get(format!("/c/{}/messages", uids[0])).acting_as(&user).await
                }
            })
            .await;
        let statuses = statuses(&ended);
        assert!(statuses.iter().all(|status| *status < 500), "{statuses:?}");
        assert_eq!(
            settled(&races.applications[0], &user, &uids[0]).await[1]["status"],
            "stopped"
        );
        races
            .first(async || db::query!("UPDATE loop_runs SET status = 'done'").update().await)
            .await?;
    }

    assert_eq!(races.deadlocks().await?, 0);

    Ok(())
}

/// Every person asks once in ten seconds, six times as often as people do.
#[tokio::test(flavor = "multi_thread")]
async fn a_hundred_people_lose_no_answer() -> laravel::Result<()> {
    const PEOPLE: u32 = 100;
    let races = Races::new().await?;
    let people = races
        .first(async || {
            connect_model().await;
            enough_money().await?;
            let mut people = Vec::new();
            for number in 0..PEOPLE {
                people.push(person(&format!("person{number}@example.com")).await);
            }

            Ok::<_, laravel::Error>(people)
        })
        .await?;
    let app = &races.applications[0];

    let answers = join_all((0..PEOPLE).zip(&people).map(async |(number, user)| {
        let mut answers = Vec::new();
        tokio::time::sleep(Duration::from_millis(100) * number).await;
        for round in 0..3 {
            let next = tokio::time::Instant::now() + Duration::from_secs(10);
            let uid = start_chat(app, user, &format!("word by word {round}")).await;
            opened(app, user, &uid).await;
            tokio::time::sleep(Duration::from_secs(4)).await;
            let answer = settled(app, user, &uid).await.swap_remove(1);
            answers.push((answer["status"].clone(), answer["content"].clone()));
            tokio::time::sleep_until(next).await;
        }

        answers
    }))
    .await;

    let lost: Vec<_> = answers
        .into_iter()
        .flatten()
        .filter(|(status, words)| status != "done" || *words != counted())
        .collect();
    assert!(lost.is_empty(), "{} answers are lost: {lost:?}", lost.len());

    Ok(())
}

/// The most memory this process had since the last call, in megabytes.
#[cfg(target_os = "linux")]
fn peak() -> u64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    std::fs::write("/proc/self/clear_refs", "5").unwrap();
    let line = status.lines().find_map(|line| line.strip_prefix("VmHWM:")).unwrap();

    line.trim().trim_end_matches(" kB").parse::<u64>().unwrap() / 1024
}

#[cfg(target_os = "linux")]
#[tokio::test]
async fn an_export_holds_one_version_at_a_time() -> laravel::Result<()> {
    let races = Races::new().await?;
    let user = races
        .first(async || {
            let user = person("ann@example.com").await;
            let (user_id, workspace_id) = (user.id, Seat::of(&user).await?.workspace_id);
            let id = db::query!(
                "INSERT INTO artifacts (uid, workspace_id, user_id, kind, title, created_at, updated_at)
                 VALUES ('long', {workspace_id}, {user_id}, 'code', 'Long', 1, 1) RETURNING id"
            )
            .insert_returning_id()
            .await?;
            db::query!(
                "INSERT INTO artifact_versions (artifact_id, number, content, note, author, created_at)
                 SELECT {id}, number, repeat('x', 1000000), '', 'user', 1 FROM generate_series(1, 100) number"
            )
            .insert()
            .await?;

            Ok::<_, laravel::Error>(user)
        })
        .await?;

    peak();
    let before = peak();
    races.applications[0].get("/export").acting_as(&user).await.assert_ok();
    let grown = peak().saturating_sub(before);

    assert!(grown < 50, "the export took {grown} MB for 100 MB of versions");

    Ok(())
}
