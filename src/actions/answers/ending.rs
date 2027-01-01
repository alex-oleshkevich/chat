use std::time::Instant;

use laravel::ai::FinishReason;
use laravel::container::Inject;
use laravel::{db, lang};

use super::Run;
use super::bill::pay;
use super::history::fold;
use super::writing::{Ending, Outcome, failure_code, wait_out};
use crate::actions::chats::{self, ChatEvent};
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::small::{self, Titled};
use crate::actions::{asks, comparisons, queue, researches};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::turn;

/// People who wait longer than this go and do something else.
const LONG_WAIT_MS: i64 = 30_000;

pub(super) async fn wrap_up(run: &Run, outcome: Outcome, live: &Live) -> laravel::Result<()> {
    let settled = settle(run, outcome).await;
    live.finished(run.answer_id);
    if let Err(error) = queue::go_on(run.chat_id, None).await {
        tracing::error!(%error, chat_id = run.chat_id, "the questions in line do not go on");
    }
    // Of several answers to one question only the last one does what the chat needs once.
    if !matches!(settled, Ok(false)) {
        // A title and a summary cost money, so they wait until the plan is there again.
        if !run.free {
            name_chat(run).await?;
        }
        if let Err(error) = call_back(run).await {
            tracing::error!(%error, chat_id = run.chat_id, "the person is not told about the answer");
        }
        if !run.free
            && let Err(error) = fold(run).await
        {
            tracing::info!(%error, chat_id = run.chat_id, "a long chat goes on without a summary");
        }
    }

    settled.map(drop)
}

/// Tells a person who has gone away that an answer they waited for is ready, or that a research has failed.
async fn call_back(run: &Run) -> laravel::Result<()> {
    let (chat_id, user) = (run.chat_id, &run.desk.user);
    let answer_id = comparisons::seen_at(run.answer_id).await?;
    let live: Inject<Live> = laravel::resolve().await?;
    // A scheduled task tells about itself.
    if run.desk.unattended
        || run.desk.rehearsal
        || now_ms() - run.asked_at < LONG_WAIT_MS
        || live.is_seen(chat_id, user.id)
    {
        return Ok(());
    }
    let ended: Option<(String, String, bool)> = db::query!(
        "SELECT c.uid, CASE WHEN c.temporary THEN '' ELSE c.title END, m.status IN ('done', 'truncated')
         FROM chats c JOIN messages m ON m.id = {answer_id}
         WHERE c.id = {chat_id} AND c.deleted_at IS NULL AND m.status <> 'stopped'"
    )
    .select_one_as()
    .await?;
    let Some((uid, title, ready)) = ended else {
        return Ok(());
    };
    // Questions in line wait behind a failed answer, so nothing else would tell about it.
    let silent = if ready {
        queue::is_busy(chat_id, user.id).await?
    } else {
        run.research.is_none()
    };
    if silent {
        return Ok(());
    }
    lang::set_locale(&user.locale);

    notices::tell(Notice {
        workspace_id: run.desk.seat.workspace_id,
        user_id: user.id,
        kind: Kind::Answer,
        title: &if ready {
            lang::get!("The answer is ready")
        } else {
            lang::get!("The research has failed")
        },
        body: &title,
        link: &format!("/c/{uid}?at={answer_id}"),
        reference: Some(format!("answer:{chat_id}")),
        needs: false,
    })
    .await
}

/// Gives a new chat a title by its first answer. Until then it carries the first words of the question.
async fn name_chat(run: &Run) -> laravel::Result<()> {
    let (chat_id, answer_id, question_id) = (run.chat_id, run.answer_id, run.question_id);
    // In a comparison the last answer may have failed when others are fine.
    let ready = db::query!(
        "SELECT m.id FROM chats c JOIN messages m ON m.parent_id = {question_id} AND m.role = 'assistant' AND m.status = 'done'
         WHERE c.id = {chat_id} AND NOT c.named AND EXISTS (SELECT 1 FROM model_roles WHERE role = 'fast')
         ORDER BY m.id = {answer_id} DESC, m.id LIMIT 1"
    )
    .scalar::<i64>()
    .await?;
    let Some(answer_id) = ready else {
        return Ok(());
    };
    let words = db::query!(
        "SELECT substr(q.content, 1, 2000) || chr(10) || substr(a.content, 1, 1000) FROM messages q JOIN messages a ON a.id = {answer_id}
         WHERE q.id = {question_id}"
    )
    .scalar::<String>()
    .await?
    .unwrap_or_default();
    let mut work = run.desk.work("text");
    work.message_id = None;
    let title = match small::ask::<Titled>(&work, small::TITLE, &words).await {
        Ok(titled) => titled.title.trim().chars().take(80).collect::<String>(),
        Err(error) => {
            tracing::info!(%error, chat_id, "the chat keeps its first words as the title");
            return Ok(());
        }
    };
    if title.is_empty() {
        return Ok(());
    }

    turn::write(async |_| {
        let named = db::query!("UPDATE chats SET title = {title}, named = true WHERE id = {chat_id} AND NOT named")
            .update()
            .await?;
        if named == 0 {
            return Ok(());
        }

        chats::publish(chat_id, &ChatEvent::Title { title: title.clone() }).await
    })
    .await
}

/// Nobody works on these steps any more.
pub(super) async fn close_steps(answer_id: i64) -> laravel::Result<()> {
    db::query!(
        "UPDATE message_steps SET status = 'failed' WHERE message_id = {answer_id} AND status IN ('running', 'asking')"
    )
    .update()
    .await?;

    Ok(())
}

/// Whether an answer without words left anything else: a picture, a card, a letter sent through a service.
async fn made_something(answer_id: i64) -> laravel::Result<bool> {
    let made = db::query!(
        "SELECT count(*) FROM message_steps s WHERE s.message_id = {answer_id} AND s.status = 'done' AND s.tool NOT IN
           ('web_search', 'read_page', 'read_file', 'look_at_picture', 'read_earlier', 'read_artifact', 'search_folder', 'search_past',
            'remember', 'forget', 'keep_finding')
         AND NOT EXISTS (SELECT 1 FROM messages m JOIN chats c ON c.id = m.chat_id
           JOIN connections n ON n.workspace_id = c.workspace_id JOIN connection_tools t ON t.connection_id = n.id
           WHERE m.id = s.message_id AND t.reads_only AND s.tool = 'service/' || replace(n.name, '/', ' ') || '/' || t.title)"
    )
    .scalar::<i64>()
    .await?;

    Ok(made.unwrap_or(0) > 0)
}

/// False while other answers to the same question are still being written.
async fn settle(run: &Run, outcome: Outcome) -> laravel::Result<bool> {
    let silent = outcome.answer_chars == 0 && !made_something(run.answer_id).await?;
    let (status, error_code, label) = match &outcome.ending {
        Ending::Finished(FinishReason::ContentFilter) => ("failed", Some("refused"), "refused"),
        Ending::Finished(_) if silent => ("failed", Some("empty"), "empty"),
        Ending::Finished(FinishReason::Length) => ("truncated", None, "truncated"),
        Ending::Finished(_) => ("done", None, "ok"),
        Ending::Cancelled => ("stopped", None, "stopped"),
        Ending::Interrupted => ("interrupted", None, "interrupted"),
        Ending::Failed(error) => {
            tracing::warn!(%error, answer = run.answer_id, "answer failed");

            let code = match failure_code(error) {
                "no_credit" if run.model.on_own_key => "key_rejected",
                code => code,
            };
            if code == "no_credit" {
                let provider_id = run.model.provider_id;
                db::query!("UPDATE providers SET balance_nano = 0 WHERE id = {provider_id}")
                    .update()
                    .await?;
            }

            ("failed", Some(code), "error")
        }
    };
    let (chat_id, answer_id, now) = (run.chat_id, run.answer_id, now_ms());

    let since = Instant::now();
    loop {
        let settled = turn::write(async |_| {
            if !finish(answer_id, status, error_code).await? {
                return Ok(true);
            }
            pay(run, &outcome, label).await?;
            researches::close(answer_id, status).await?;
            db::query!("UPDATE chats SET updated_at = {now} WHERE id = {chat_id}")
                .update()
                .await?;

            close_steps(answer_id).await?;

            chats::publish_message(chat_id, answer_id).await?;
            let last = chats::active_answers(chat_id).await?.is_empty();
            if last {
                comparisons::leave_failed(chat_id, answer_id).await?;
            }
            queue::turned(chat_id).await?;

            Ok(last)
        })
        .await;
        match settled {
            Ok(last) => return Ok(last),
            Err(error) => wait_out(error, since).await?,
        }
    }
}

/// False when the answer was already closed by someone else.
pub(super) async fn finish(id: i64, status: &str, error_code: Option<&str>) -> laravel::Result<bool> {
    let now = now_ms();

    let closed = db::query!(
        "UPDATE messages SET status = {status}, error_code = {error_code}, finished_at = {now}
         WHERE id = {id} AND status = 'streaming'"
    )
    .update()
    .await?;
    if closed == 0 {
        return Ok(false);
    }

    chats::index(id).await?;
    asks::close(id).await?;

    Ok(true)
}
