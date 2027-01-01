use std::sync::Arc;
use std::sync::atomic::AtomicI64;

use laravel::container::Inject;
use laravel::prelude::*;
use laravel::{db, lang, task};

use super::bill::{bill_cut, charge};
use super::ending::{close_steps, finish, wrap_up};
use super::research::{conduct, step_tokens};
use super::writing::{Ending, Outcome};
use super::{Run, TOOL_CHARS};
use crate::actions::chats::{self, Depth};
use crate::actions::researches::{self, Errand, Research};
use crate::actions::tools::Desk;
use crate::actions::{choices, comparisons, queue};
use crate::models::{Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::turn;

#[derive(db::FromRow)]
pub(super) struct CutAnswer {
    pub(super) chat_id: i64,
    pub(super) question_id: i64,
    pub(super) written: i64,
    pub(super) model_id: i64,
    pub(super) call_id: Option<i64>,
    pub(super) sent: bool,
}

// A streaming answer that no task here writes was cut by a restart. It keeps its text and is billed for it.
pub async fn recover(live: Inject<Live>) -> laravel::Result<()> {
    let before = now_ms() - 15_000;
    let streaming = db::query!("SELECT id FROM messages WHERE status = 'streaming' AND created_at < {before}")
        .select_as::<i64>()
        .await?;

    for id in streaming.into_iter().filter(|id| !live.is_running(*id)) {
        if let Some(research) = researches::of_answer(id).await? {
            match go_on(research, &live).await {
                Ok(()) => continue,
                Err(error) => tracing::error!(%error, answer = id, "a research cut by a restart cannot go on"),
            }
        }
        turn::write(async |_| {
            let cut: CutAnswer = db::query!(
                "SELECT m.chat_id, coalesce(m.parent_id, 0) AS question_id, length(m.content) AS written,
                   coalesce(m.model_id, 0) AS model_id, u.id AS call_id, coalesce(u.status = 'sent', false) AS sent
                 FROM messages m LEFT JOIN usage_calls u ON u.message_id = m.id AND u.status IN ('held', 'sent')
                   AND u.origin IN ('chat', 'research') WHERE m.id = {id}"
            )
            .select_one_as()
            .await?
            .or_abort(404)?;
            if !finish(id, "interrupted", None).await? {
                return Ok(());
            }

            if let Some(call_id) = cut.call_id {
                let bill = if cut.sent { bill_cut(&cut).await? } else { None };
                charge(call_id, "interrupted", bill).await?;
            }
            researches::close(id, "interrupted").await?;

            chats::publish_message(cut.chat_id, id).await?;
            if chats::active_answers(cut.chat_id).await?.is_empty() {
                comparisons::leave_failed(cut.chat_id, id).await?;
            }

            queue::turned(cut.chat_id).await
        })
        .await?;
    }

    Ok(())
}

/// Takes up a research where a restart cut it: the search goes on from the material it has, the report is written again.
async fn go_on(research: Research, live: &Inject<Live>) -> laravel::Result<()> {
    let answer_id = research.answer_id;
    let last_try = research.attempt >= researches::MOST_ATTEMPTS;
    let (run, mut outcome) = revive(research).await?;
    if last_try {
        outcome.ending = Ending::Interrupted;

        return wrap_up(&run, outcome, live).await;
    }

    let cancel = live.started(answer_id);
    let live = live.clone();
    let started = task::background(async move {
        let (run, outcome) = conduct(run, outcome, &live, &cancel).await;

        wrap_up(&run, outcome, &live).await
    });
    if let Err(error) = started {
        // A server that is closing leaves the work to the next one.
        tracing::info!(%error, answer_id, "a research waits for the next start");
    }

    Ok(())
}

#[derive(db::FromRow)]
struct CutResearch {
    chat_id: i64,
    question_id: i64,
    workspace_id: i64,
    created_at: i64,
    model_id: i64,
    written: i64,
    steps: i64,
    temporary: bool,
    call_id: i64,
    hold_nano: i64,
    markup: i64,
    raw_usage: Option<String>,
}

async fn revive(research: Research) -> laravel::Result<(Run, Outcome)> {
    let (answer_id, searches) = (research.answer_id, research.state == "searching");
    let origin = if searches { "research" } else { "chat" };
    let cut: CutResearch = db::query!(
        "SELECT m.chat_id, m.parent_id AS question_id, u.workspace_id, m.created_at, m.model_id,
           length(m.content) AS written, c.temporary, u.id AS call_id, u.hold_nano, u.markup_permille AS markup, u.raw_usage,
           (SELECT coalesce(max(s.seq), 0) FROM message_steps s WHERE s.message_id = m.id) AS steps
         FROM messages m JOIN chats c ON c.id = m.chat_id JOIN usage_calls u ON u.message_id = m.id
         WHERE m.id = {answer_id} AND u.origin = {origin} AND u.status IN ('held', 'sent')"
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    let user = User::find_or_fail(research.user_id).await?;
    lang::set_locale(&user.locale);
    let seat = Seat::in_workspace(&user, cut.workspace_id).await?;
    let model_id = if searches {
        research.gather_model_id
    } else {
        cut.model_id
    };
    let model = choices::available(model_id).await?;
    researches::try_again(&research).await?;
    close_steps(answer_id).await?;

    let errand = if searches {
        Some(Arc::new(Errand::of(&research).await?))
    } else {
        None
    };
    let run = Run {
        chat_id: cut.chat_id,
        question_id: cut.question_id,
        answer_id,
        call_id: cut.call_id,
        chosen_id: research.write_model_id,
        free: false,
        max_tokens: step_tokens(&model),
        model,
        depth: Depth::Research,
        markup: cut.markup,
        tool_chars: if searches { TOOL_CHARS } else { 0 },
        hold_nano: Arc::new(AtomicI64::new(cut.hold_nano)),
        desk: Desk {
            user,
            seat,
            chat_id: cut.chat_id,
            answer_id,
            web: searches,
            errand,
            temporary: cut.temporary,
            rehearsal: false,
            reads_only: false,
            unattended: false,
            aloud: false,
            room: chats::is_room(cut.chat_id).await?,
            sessions: Arc::default(),
            drawn: Arc::default(),
            papers: Arc::default(),
        },
        asked_at: cut.created_at,
        research: Some(Arc::new(research)),
        started_at: now_ms(),
        prior_nano: 0,
        prompt_tokens: 0,
    };
    let mut outcome = Outcome {
        usage: serde_json::from_str(cut.raw_usage.as_deref().unwrap_or("[]"))?,
        steps: cut.steps,
        prompt_chars: run.told().await?.chars(&run),
        open_chars: usize::try_from(cut.written)?,
        responded: true,
        ..Outcome::default()
    };
    if searches {
        outcome.start_over(run.max_tokens);
    }

    Ok((run, outcome))
}
