use std::sync::Arc;
use std::sync::atomic::AtomicI64;
use std::time::{Duration, Instant};

use laravel::ai::{FinishReason, Keep, Prune, Usage};
use laravel::db;
use laravel::prelude::*;
use tokio_util::sync::CancellationToken;

use super::bill::{open_call, pay};
use super::ending::close_steps;
use super::history::{count_chars, history};
use super::writing::{Ending, Outcome, drive, passes, wait_out};
use super::{FAIR_ANSWER_TOKENS, LEAST_ANSWER_TOKENS, NothingFound, Run, TOOL_CHARS, UsedUp, place_answer};
use crate::actions::chats::{self, Depth};
use crate::actions::researches::{self, Errand, Research};
use crate::actions::tools::Desk;
use crate::actions::{charges, choices, queue};
use crate::models::{AiModel, Job, Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::price::estimate_tokens;
use crate::support::turn;

/// A search thinks and calls tools within this in one step.
const SEARCH_STEP_TOKENS: u32 = 16_000;

pub(super) async fn is_research(question_id: i64) -> laravel::Result<bool> {
    let asked = db::query!("SELECT depth = 'research' FROM messages WHERE id = {question_id}")
        .scalar::<bool>()
        .await?;

    Ok(asked == Some(true))
}

/// One model searches and another one, chosen in the chat, writes the report.
pub(super) async fn begin_research(
    user: &User,
    seat: &Seat,
    chat_id: i64,
    question_id: i64,
    author: AiModel,
    asked: researches::Asked,
) -> laravel::Result<Run> {
    let temporary = db::query!("SELECT temporary FROM chats WHERE id = {chat_id}")
        .scalar::<bool>()
        .await?
        .or_abort(404)?;
    let talk = history(chat_id, question_id, author.sees_images, author.context_tokens).await?;
    let terms = researches::agree(user, &author, asked, estimate_tokens(count_chars(&talk))).await?;
    let answer_id = place_answer(user, chat_id, question_id, &author, None).await?;
    let research = researches::open(user.id, question_id, answer_id, &author, &terms).await?;
    let desk = Desk {
        user: user.clone(),
        seat: seat.clone(),
        chat_id,
        answer_id,
        web: true,
        errand: Some(Arc::new(Errand::of(&research).await?)),
        temporary,
        rehearsal: false,
        reads_only: false,
        unattended: false,
        aloud: false,
        room: chats::is_room(chat_id).await?,
        sessions: Arc::default(),
        drawn: Arc::default(),
        papers: Arc::default(),
    };
    let markup = charges::markup("text", &terms.gather).await?;
    let mut run = Run {
        chat_id,
        question_id,
        answer_id,
        call_id: 0,
        chosen_id: author.id,
        free: false,
        max_tokens: step_tokens(&terms.gather),
        model: terms.gather,
        depth: Depth::Research,
        markup,
        tool_chars: TOOL_CHARS,
        hold_nano: Arc::default(),
        desk,
        asked_at: now_ms(),
        research: Some(Arc::new(research)),
        started_at: now_ms(),
        prior_nano: 0,
        prompt_tokens: 0,
    };
    let free = researches::free(answer_id).await?.unwrap_or(0) * 1000 / markup;
    let hold = run.model.price().cost_nano(&Usage {
        input_tokens: estimate_tokens(run.told().await?.chars(&run)),
        output_tokens: FAIR_ANSWER_TOKENS,
        ..Usage::default()
    });
    let hold = hold.min(free);
    run.call_id = open_call(
        &run.desk,
        &run.model,
        ("research", "text"),
        run.model.funding(),
        hold,
        markup,
    )
    .await?;
    run.hold_nano = Arc::new(AtomicI64::new(hold));
    queue::turned(chat_id).await?;

    Ok(run)
}

pub(super) fn step_tokens(model: &AiModel) -> u32 {
    model
        .max_output_tokens
        .and_then(|most| u32::try_from(most).ok())
        .map_or(SEARCH_STEP_TOKENS, |most| most.min(SEARCH_STEP_TOKENS))
}

/// Searches, then writes the report from what was found. Both stages may begin in the middle, after a restart.
pub(super) async fn conduct(run: Run, before: Outcome, live: &Live, cancel: &CancellationToken) -> (Run, Outcome) {
    let (run, outcome) = if run.searches() {
        let mut searched = search(&run, before, live, cancel).await;
        if cancel.is_cancelled() {
            searched.ending = Ending::Cancelled;
            return (run, searched);
        }
        match start_report(&run, &searched).await {
            Ok(Some(report)) => (report, searched.next_stage()),
            Ok(None) => {
                if !matches!(searched.ending, Ending::Failed(_)) {
                    searched.ending = Ending::Failed(NothingFound.into());
                }
                return (run, searched);
            }
            Err(error) => {
                searched.ending = Ending::Failed(error);
                return (run, searched);
            }
        }
    } else {
        // A report cut by a restart is written again from its beginning.
        match write_again(&run, &before, run.model.clone()).await {
            Ok(Some(report)) => (report, before.next_stage()),
            Ok(None) => return (run, before),
            Err(error) => {
                return (
                    run,
                    Outcome {
                        ending: Ending::Failed(error),
                        ..before
                    },
                );
            }
        }
    };

    let outcome = drive(&run, cancel, outcome).await;
    match replace_author(&run, &outcome).await {
        Ok(Some(spare)) => {
            let outcome = drive(&spare, cancel, outcome.next_stage()).await;

            (spare, outcome)
        }
        Ok(None) => (run, outcome),
        Err(error) => {
            tracing::warn!(%error, "nobody could write the report instead");

            (run, outcome)
        }
    }
}

/// Collects the material until it is enough, the time is over, or the person wants the report now.
async fn search(run: &Run, before: Outcome, live: &Live, cancel: &CancellationToken) -> Outcome {
    let enough = live.searching(run.answer_id);
    let halt = cancel.child_token();
    let time = run
        .research
        .as_ref()
        .map_or(Duration::ZERO, |research| research.time_to_search());
    if time.is_zero() {
        return before;
    }

    let work = drive(run, &halt, before);
    tokio::pin!(work);
    let outcome = tokio::select! {
        outcome = &mut work => outcome,
        () = async {
            tokio::select! {
                () = enough.cancelled() => {}
                () = tokio::time::sleep(time) => {}
            }
        } => {
            halt.cancel();
            work.await
        }
    };
    live.searched(run.answer_id);

    outcome
}

/// Pays for the search and hands the material to the author. None when there is nothing to write from.
async fn start_report(run: &Run, searched: &Outcome) -> laravel::Result<Option<Run>> {
    let research = run.research.as_deref().or_abort(500)?;
    let cut = !matches!(searched.ending, Ending::Finished(FinishReason::Stop));
    if let Ending::Failed(error) = &searched.ending {
        tracing::warn!(%error, answer = run.answer_id, "the search ended early");
    }
    if researches::found(research).await?.is_none() {
        return Ok(None);
    }
    let author = choices::available(research.write_model_id).await;

    let since = Instant::now();
    loop {
        let written = turn::write(async |_| {
            let label = if cut { "cut" } else { "ok" };
            pay(run, searched, label).await?;
            close_steps(run.answer_id).await?;
            let research = researches::write_up(research, cut).await?;
            let report = match &author {
                Ok(author) => open_report(run, &research, author.clone()).await?,
                Err(_) => None,
            };
            let report = match report {
                Some(report) => report,
                None => {
                    let spare = run.model.clone();
                    let report = open_report(run, &research, spare).await?.ok_or(UsedUp)?;
                    name_author(&report, &run.author_name().await?).await?;

                    report
                }
            };
            chats::publish_message(run.chat_id, run.answer_id).await?;

            Ok(Some(report))
        })
        .await;
        match written {
            Ok(report) => return Ok(report),
            Err(error) => wait_out(error, since).await?,
        }
    }
}

/// The stage of the report with its own line in the bill. None when its author costs more than what is left.
async fn open_report(run: &Run, research: &Research, author: AiModel) -> laravel::Result<Option<Run>> {
    let markup = charges::markup("text", &author).await?;
    let mut report = Run {
        model: author,
        markup,
        tool_chars: 0,
        desk: Desk {
            errand: None,
            web: false,
            ..run.desk.clone()
        },
        research: Some(Arc::new(research.clone())),
        started_at: now_ms(),
        prior_nano: 0,
        prompt_tokens: 0,
        ..run.clone()
    };
    let input_tokens = estimate_tokens(report.told().await?.chars(&report)) * 3 / 2;
    let free = researches::free(run.answer_id).await?.unwrap_or(0) * 1000 / markup;
    let price = report.model.price();
    let own_limit = report.model.max_output_tokens.and_then(|most| u64::try_from(most).ok());
    let most = price
        .affordable_output(input_tokens, free)
        .min(research.size.report_tokens() * 2)
        .min(own_limit.unwrap_or(u64::MAX));
    if most < LEAST_ANSWER_TOKENS {
        return Ok(None);
    }
    let hold = price.cost_nano(&Usage {
        input_tokens,
        output_tokens: most,
        ..Usage::default()
    });
    report.max_tokens = u32::try_from(most)?;
    report.hold_nano = Arc::new(AtomicI64::new(hold));
    report.call_id = open_call(
        &report.desk,
        &report.model,
        ("chat", "text"),
        report.model.funding(),
        hold,
        markup,
    )
    .await?;

    Ok(Some(report))
}

/// Gives the report to another model when the author failed or said nothing. It happens once.
async fn replace_author(run: &Run, outcome: &Outcome) -> laravel::Result<Option<Run>> {
    let failed = match &outcome.ending {
        Ending::Cancelled | Ending::Interrupted => false,
        Ending::Failed(_) | Ending::Finished(FinishReason::ContentFilter) => true,
        Ending::Finished(_) => outcome.answer_chars == 0,
    };
    let Some(research) = run.research.as_deref().filter(|_| failed) else {
        return Ok(None);
    };
    let spare = if research.gather_model_id == run.model.id {
        run.model.stand_in(Job::Chat).await?
    } else {
        Some(choices::available(research.gather_model_id).await?)
    };
    let Some(spare) = spare else {
        return Ok(None);
    };
    tracing::warn!(
        failed = run.model.slug,
        spare = spare.slug,
        "another model writes the report"
    );

    write_again(run, outcome, spare).await
}

/// Begins the report anew. The service pays for the lost one, or there would be no money for this.
async fn write_again(run: &Run, lost: &Outcome, author: AiModel) -> laravel::Result<Option<Run>> {
    let research = run.research.as_deref().or_abort(500)?;
    let (answer_id, call_id, absent) = (run.answer_id, run.call_id, run.author_name().await?);

    let since = Instant::now();
    let report = loop {
        let report = turn::write(async |_| {
            db::query!("UPDATE usage_calls SET funding = 'failed' WHERE id = {call_id}")
                .update()
                .await?;
            pay(run, lost, "error").await?;
            let Some(report) = open_report(run, research, author.clone()).await? else {
                return Err(UsedUp.into());
            };
            db::query!("UPDATE messages SET content = '' WHERE id = {answer_id}")
                .update()
                .await?;
            if report.model.id != run.model.id {
                name_author(&report, &absent).await?;
            }
            chats::publish_message(run.chat_id, answer_id).await?;

            Ok(report)
        })
        .await;
        match report {
            Err(error) if passes(&error) => {
                if let Err(error) = wait_out(error, since).await {
                    break Err(error);
                }
            }
            report => break report,
        }
    };

    match report {
        Ok(report) => Ok(Some(report)),
        // Nothing has changed: the lost report stays as it is.
        Err(error) if error.is::<UsedUp>() => Ok(None),
        Err(error) => Err(error),
    }
}

async fn name_author(run: &Run, absent: &str) -> laravel::Result<()> {
    let (answer_id, model) = (run.answer_id, &run.model);
    db::query!(
        "UPDATE messages SET model_id = {model.id}, model_name = {model.name}, stands_in_for = {absent} WHERE id = {answer_id}"
    )
    .update()
    .await?;

    Ok(())
}

/// The thoughts go with the pages: a message with nothing else in it is refused by providers.
pub(super) fn old_pages(fresh: usize) -> Prune {
    Prune::default()
        .reasoning(Keep::LastMessages(fresh))
        .tool_calls(Keep::LastMessages(fresh))
        .only_tools(["web_search", "read_page"])
}

#[cfg(test)]
mod tests {
    use super::*;
    use laravel::ai;
    use laravel::ai::Message;
    use laravel::ai::ToolCall;
    use serde_json::json;

    #[test]
    fn a_long_research_forgets_pages_and_keeps_findings() {
        let step = |id: &str, tool: &str| {
            let call = ToolCall {
                id: id.to_owned(),
                name: tool.to_owned(),
                arguments: json!({}),
                result_id: None,
            };
            let result = json!({ "id": id, "name": tool, "arguments": {}, "output": { "kind": "text", "value": "x" } });
            let mut asked = Message::assistant("");
            asked.content = vec![
                ai::ContentPart::Reasoning {
                    text: "Look there".to_owned(),
                    signature: None,
                },
                ai::ContentPart::ToolCall(call),
            ];

            [
                asked,
                Message::tool_results(vec![serde_json::from_value(result).unwrap()]),
            ]
        };
        let told = [
            vec![Message::user("Compare kilns")],
            step("1", "read_page").to_vec(),
            step("2", "keep_finding").to_vec(),
            step("3", "read_page").to_vec(),
        ]
        .concat();

        let kept = ai::prune_messages(&told, &old_pages(2));

        let tools: Vec<&str> = kept
            .iter()
            .flat_map(Message::tool_calls)
            .map(|call| call.name.as_str())
            .collect();
        assert_eq!(tools, ["keep_finding", "read_page"]);
        assert_eq!(kept.len(), 5, "no message is left with thoughts alone: {kept:?}");
    }
}
