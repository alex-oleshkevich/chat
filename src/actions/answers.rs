use std::time::{Duration, Instant};

use futures_util::StreamExt;
use laravel::ai::{self, Agent, Event, FinishReason, Message, ProviderOptions, Usage};
use laravel::container::Inject;
use laravel::prelude::*;
use laravel::{db, task};
use serde_json::json;
use tokio_util::sync::CancellationToken;

use crate::actions::budgets;
use crate::actions::chats::{self, ChatEvent};
use crate::models::{AiModel, ProviderKind, Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::price::{Entry, Price, estimate_tokens};

const FLUSH_EVERY: Duration = Duration::from_millis(33);
const MAX_ANSWER_BYTES: usize = 2_000_000;
const MAX_ANSWER_TOKENS: u32 = 32_000;
const LEAST_ANSWER_TOKENS: u64 = 500;
const FAIR_ANSWER_TOKENS: u64 = 4_000;
const THINKING_TOKENS_PER_SECOND: u64 = 60;
const ATTEMPTS: u32 = 3;

pub struct ChatAgent {
    pub instructions: String,
}

#[ai::agent(max_steps = 1)]
impl Agent for ChatAgent {
    type Output = String;

    fn instructions(&self) -> String {
        self.instructions.clone()
    }
}

#[derive(Clone)]
pub struct Run {
    chat_id: i64,
    question_id: i64,
    answer_id: i64,
    call_id: i64,
    model: AiModel,
    max_tokens: u32,
}

impl Run {
    // Such servers refuse a request whose limit does not fit the model, and their models do not tell their size.
    fn counts_itself(&self) -> bool {
        self.model.kind == ProviderKind::Compatible && self.model.max_output_tokens.is_none()
    }
}

// One answer takes a third of the money left, so several chats can run at once and still fit the limit together.
fn answer_tokens(affordable: u64) -> u64 {
    (affordable / 3)
        .max(affordable.min(FAIR_ANSWER_TOKENS))
        .min(u64::from(MAX_ANSWER_TOKENS))
}

pub async fn begin(user: &User, seat: &Seat, chat_id: i64, question_id: i64, model: AiModel) -> laravel::Result<Run> {
    chats::ensure_idle(chat_id).await?;

    // The real count is only known at the end, and some languages take more tokens than the estimate.
    let input_tokens = estimate_tokens(prompt_chars(chat_id, question_id).await?) * 3 / 2;
    let room = budgets::room(user, seat).await?;
    let affordable = answer_tokens(model.price().affordable_output(input_tokens, room.nano));
    if affordable < LEAST_ANSWER_TOKENS {
        laravel::abort!(409, "{}", room.refusal);
    }
    let output_tokens = model
        .max_output_tokens
        .and_then(|most| u64::try_from(most).ok())
        .map_or(affordable, |most| affordable.min(most));
    let hold = model.price().cost_nano(&Usage {
        input_tokens,
        output_tokens,
        ..Usage::default()
    });

    let now = now_ms();
    let (workspace_id, user_id) = (seat.workspace_id, user.id);
    let AiModel {
        id: model_id,
        name,
        kind,
        provider_name,
        slug,
        ..
    } = &model;

    let answer_id = db::query!(
        "INSERT INTO messages (chat_id, parent_id, role, content, status, model_id, model_name, created_at)
         VALUES ({chat_id}, {question_id}, 'assistant', '', 'streaming', {model_id}, {name}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    let call_id = db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, chat_id, message_id, origin, funding, kind, provider_kind,
           provider_name, model_slug, model_name, status, hold_nano, created_at)
         VALUES ({workspace_id}, {user_id}, {chat_id}, {answer_id}, 'chat', 'platform_key', 'text', {kind},
           {provider_name}, {slug}, {name}, 'held', {hold}, {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)?;

    db::query!(
        "UPDATE chats SET head_id = {answer_id}, model_id = {model_id}, updated_at = {now} WHERE id = {chat_id}"
    )
    .update()
    .await?;

    chats::publish_message(chat_id, question_id).await?;
    chats::publish_message(chat_id, answer_id).await?;
    chats::publish(chat_id, &ChatEvent::Head { id: answer_id }).await?;

    Ok(Run {
        chat_id,
        question_id,
        answer_id,
        call_id,
        model,
        max_tokens: u32::try_from(output_tokens).unwrap_or(MAX_ANSWER_TOKENS),
    })
}

async fn prompt_chars(chat_id: i64, question_id: i64) -> laravel::Result<usize> {
    let words: usize = history(chat_id, question_id)
        .await?
        .iter()
        .map(|message| message.text().chars().count())
        .sum();

    Ok(words + instructions(chat_id).await?.chars().count())
}

// Detached from the request: a client that hangs up after the commit must not leave an answer nobody writes.
pub async fn launch<T, W>(work: W) -> laravel::Result<T>
where
    T: Send + 'static,
    W: Future<Output = laravel::Result<(T, Option<Run>)>> + Send + 'static,
{
    task::spawn(async move {
        let (value, run) = work.await?;

        if let Some(run) = run {
            let live: Inject<Live> = laravel::resolve().await?;
            let cancel = live.started(run.answer_id);

            task::background(async move {
                let outcome = drive(&run, &cancel).await;
                let settled = settle(&run, outcome).await;
                live.finished(run.answer_id);

                settled
            })?;
        }

        Ok(value)
    })
    .await?
}

async fn history(chat_id: i64, question_id: i64) -> laravel::Result<Vec<Message>> {
    let turns: Vec<(String, String)> = db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM messages WHERE id = {question_id} AND chat_id = {chat_id}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id
         )
         SELECT m.role, m.content FROM path p JOIN messages m ON m.id = p.id WHERE m.content <> '' ORDER BY p.depth DESC"
    )
    .select()
    .await?
    .iter()
    .map(|row| Ok((row.try_get("role")?, row.try_get("content")?)))
    .collect::<laravel::Result<_>>()?;

    Ok(join_same_side(turns)
        .into_iter()
        .map(|(role, text)| {
            if role == "user" {
                Message::user(text)
            } else {
                Message::assistant(text)
            }
        })
        .collect())
}

// An answer that failed before its first word leaves two questions in a row, which some providers reject.
fn join_same_side(turns: Vec<(String, String)>) -> Vec<(String, String)> {
    let mut joined: Vec<(String, String)> = Vec::with_capacity(turns.len());

    for (role, text) in turns {
        match joined.last_mut() {
            Some((last_role, last_text)) if *last_role == role => {
                last_text.push_str("\n\n");
                last_text.push_str(&text);
            }
            _ => joined.push((role, text)),
        }
    }

    joined
}

async fn instructions(chat_id: i64) -> laravel::Result<String> {
    let today = laravel::now().date();
    let mut text = format!(
        "You are a helpful assistant in a multi-model workspace. Answer in the language of the user's last message. \
         Use Markdown when structure helps: short paragraphs, lists, tables, fenced code with a language tag. \
         If you do not know something, say so. You cannot browse the internet or open files in this chat. Today is {today}."
    );

    let rules = db::query!(
        "SELECT f.instructions FROM chats c JOIN folders f ON f.id = c.folder_id WHERE c.id = {chat_id} AND f.instructions <> ''"
    )
    .scalar::<String>()
    .await?;

    if let Some(rules) = rules {
        text.push_str("\n\nThe user set these rules for the folder this chat is in:\n");
        text.push_str(&rules);
    }

    Ok(text)
}

#[derive(Default)]
struct Outcome {
    ending: Ending,
    usage: Option<Usage>,
    served: Option<String>,
    prompt_chars: usize,
    answer_chars: usize,
    responded: bool,
    thinking_since: Option<Instant>,
    thought_for: Duration,
}

impl Outcome {
    fn stop_thinking(&mut self) {
        if let Some(since) = self.thinking_since.take() {
            self.thought_for += since.elapsed();
        }
    }
}

#[derive(Default)]
enum Ending {
    #[default]
    Cancelled,
    Finished(FinishReason),
    Failed(laravel::Error),
}

async fn drive(run: &Run, cancel: &CancellationToken) -> Outcome {
    let mut outcome = Outcome::default();

    outcome.ending = loop_attempts(run, cancel, &mut outcome)
        .await
        .unwrap_or_else(Ending::Failed);
    outcome.stop_thinking();

    outcome
}

async fn loop_attempts(run: &Run, cancel: &CancellationToken, outcome: &mut Outcome) -> laravel::Result<Ending> {
    let call_id = run.call_id;
    db::query!("UPDATE usage_calls SET status = 'sent' WHERE id = {call_id}")
        .update()
        .await?;

    let instructions = instructions(run.chat_id).await?;
    let mut messages = history(run.chat_id, run.question_id).await?;
    outcome.prompt_chars = instructions.chars().count()
        + messages
            .iter()
            .map(|message| message.text().chars().count())
            .sum::<usize>();
    let question = messages.pop().or_abort(500)?.text();

    for attempt in 1.. {
        let agent = ChatAgent {
            instructions: instructions.clone(),
        };
        let mut prompt = agent
            .prompt(&question)
            .messages(messages.clone())
            .provider(run.model.target()?)
            .model(run.model.slug.as_str())
            .timeout(30.minutes());
        if !run.counts_itself() {
            prompt = prompt.max_tokens(run.max_tokens);
        }
        if run.model.kind == ProviderKind::Anthropic {
            let cache_history =
                ProviderOptions::new().set("anthropic", "cache_control", json!({ "type": "ephemeral" }));
            prompt = prompt.provider_options(cache_history);
        }

        match write(run, cancel, prompt.stream(), outcome).await {
            Err(error) if can_retry(&error) && !outcome.responded && attempt < ATTEMPTS => {
                tracing::warn!(%error, attempt, "provider failed, retrying");
                tokio::select! {
                    () = cancel.cancelled() => return Ok(Ending::Cancelled),
                    () = tokio::time::sleep(Duration::from_millis(600 * u64::from(attempt))) => {}
                }
            }
            result => return result,
        }
    }

    unreachable!("the loop returns on its last attempt")
}

struct Writer<'a> {
    run: &'a Run,
    buffer: String,
    written: usize,
    flushed_at: Option<Instant>,
}

impl Writer<'_> {
    fn due(&self) -> Duration {
        self.flushed_at
            .map_or(Duration::ZERO, |at| FLUSH_EVERY.saturating_sub(at.elapsed()))
    }

    async fn flush(&mut self) -> laravel::Result<()> {
        if self.buffer.is_empty() {
            return Ok(());
        }

        let text = std::mem::take(&mut self.buffer);
        self.written += text.len();
        self.flushed_at = Some(Instant::now());
        let (chat_id, id) = (self.run.chat_id, self.run.answer_id);

        db::transaction(async |_| {
            db::query!("UPDATE messages SET content = content || {text} WHERE id = {id}")
                .update()
                .await?;

            chats::publish(chat_id, &ChatEvent::Delta { id, text: text.clone() }).await
        })
        .await
    }
}

async fn write(
    run: &Run,
    cancel: &CancellationToken,
    mut stream: ai::Stream<String>,
    outcome: &mut Outcome,
) -> laravel::Result<Ending> {
    let mut writer = Writer {
        run,
        buffer: String::new(),
        written: 0,
        flushed_at: None,
    };
    let mut ending = Ending::Finished(FinishReason::Stop);
    let mut failure = None;

    loop {
        tokio::select! {
            biased;
            () = cancel.cancelled() => {
                // The request is on its way, so stopping it does not return the money for the question.
                outcome.responded = true;
                ending = Ending::Cancelled;
                break;
            }
            () = tokio::time::sleep(writer.due()), if !writer.buffer.is_empty() => writer.flush().await?,
            event = stream.next() => match event {
                Some(Ok(Event::TextDelta { delta, .. })) => {
                    outcome.responded = true;
                    outcome.stop_thinking();
                    outcome.answer_chars += delta.chars().count();
                    writer.buffer.push_str(&delta);

                    let too_long =
                        run.counts_itself() && estimate_tokens(outcome.answer_chars) > u64::from(run.max_tokens);
                    if too_long || writer.written + writer.buffer.len() > MAX_ANSWER_BYTES {
                        ending = Ending::Finished(FinishReason::Length);
                        break;
                    }
                }
                Some(Ok(Event::ReasoningStart { .. })) => {
                    outcome.responded = true;
                    outcome.thinking_since.get_or_insert_with(Instant::now);
                    chats::publish(run.chat_id, &ChatEvent::Thinking { id: run.answer_id }).await?;
                }
                Some(Ok(Event::StepFinish(step))) => {
                    outcome.responded = true;
                    outcome.served = Some(step.model);
                    outcome.usage = Some(step.usage);
                    ending = Ending::Finished(step.finish_reason);
                }
                Some(Ok(_)) => {}
                Some(Err(error)) => {
                    failure = Some(error);
                    break;
                }
                None => break,
            },
        }
    }

    writer.flush().await?;

    match failure {
        Some(error) => Err(error),
        None => Ok(ending),
    }
}

fn can_retry(error: &laravel::Error) -> bool {
    error.is::<ai::RateLimited>()
        || error.is::<ai::Overloaded>()
        || error
            .downcast_ref::<ai::ProviderError>()
            .is_some_and(|error| error.status.is_some_and(|status| status >= 500))
}

fn failure_code(error: &laravel::Error) -> &'static str {
    if error.is::<ai::RateLimited>() {
        return "rate_limited";
    }
    if error.is::<ai::InsufficientCredits>() {
        return "no_credit";
    }

    match error.downcast_ref::<ai::ProviderError>().map(|error| error.status) {
        Some(Some(401 | 403)) => "key_rejected",
        Some(Some(402)) => "no_credit",
        Some(Some(404)) => "model_missing",
        Some(Some(400 | 413 | 422)) => "request_rejected",
        _ => "provider_down",
    }
}

fn bill(run: &Run, outcome: &Outcome) -> Option<(&'static str, Vec<Entry>)> {
    if !outcome.responded {
        return None;
    }

    let complete = matches!(outcome.ending, Ending::Finished(_))
        && outcome.usage.as_ref().is_some_and(|usage| usage.input_tokens > 0);
    let usage = match &outcome.usage {
        Some(usage) if complete => usage.clone(),
        _ => Usage {
            input_tokens: estimate_tokens(outcome.prompt_chars),
            output_tokens: (estimate_tokens(outcome.answer_chars)
                + outcome.thought_for.as_secs() * THINKING_TOKENS_PER_SECOND)
                .min(u64::from(run.max_tokens)),
            ..Usage::default()
        },
    };

    Some((
        if complete { "computed" } else { "estimated" },
        run.model.price().entries(&usage),
    ))
}

async fn settle(run: &Run, outcome: Outcome) -> laravel::Result<()> {
    let (status, error_code, label) = match &outcome.ending {
        Ending::Finished(FinishReason::Length) => ("truncated", None, "truncated"),
        Ending::Finished(FinishReason::ContentFilter) => ("failed", Some("refused"), "refused"),
        Ending::Finished(_) if outcome.answer_chars == 0 => ("failed", Some("empty"), "empty"),
        Ending::Finished(_) => ("done", None, "ok"),
        Ending::Cancelled => ("stopped", None, "stopped"),
        Ending::Failed(error) => {
            tracing::warn!(%error, answer = run.answer_id, "answer failed");

            ("failed", Some(failure_code(error)), "error")
        }
    };
    let bill = bill(run, &outcome);
    let raw = outcome.usage.as_ref().map(serde_json::to_string).transpose()?;
    let served = &outcome.served;
    let (chat_id, answer_id, call_id, now) = (run.chat_id, run.answer_id, run.call_id, now_ms());

    db::transaction(async |_| {
        if !finish(answer_id, status, error_code).await? {
            return Ok(());
        }
        charge(call_id, label, bill).await?;
        db::query!("UPDATE usage_calls SET raw_usage = {raw}, model_served = {served} WHERE id = {call_id}")
            .update()
            .await?;
        db::query!("UPDATE chats SET updated_at = {now} WHERE id = {chat_id}")
            .update()
            .await?;

        chats::publish_message(chat_id, answer_id).await
    })
    .await
}

async fn charge(call_id: i64, label: &str, bill: Option<(&'static str, Vec<Entry>)>) -> laravel::Result<()> {
    let now = now_ms();
    let source = bill.as_ref().map(|(source, _)| *source);
    let cost = bill
        .as_ref()
        .map(|(_, entries)| entries.iter().map(|entry| entry.amount_nano).sum::<i64>());
    let state = if bill.is_some() { "settled" } else { "void" };

    for (seq, entry) in bill.iter().flat_map(|(_, entries)| entries).enumerate() {
        let seq = seq as i64;

        db::query!(
            "INSERT INTO usage_entries (call_id, seq, meter, quantity, unit_price_pico, amount_nano, created_at)
             VALUES ({call_id}, {seq}, {entry.meter}, {entry.quantity}, {entry.unit_price_pico}, {entry.amount_nano}, {now})"
        )
        .insert()
        .await?;
    }

    db::query!(
        "UPDATE usage_calls SET status = {state}, outcome = {label}, cost_nano = {cost}, cost_source = {source},
           finished_at = {now} WHERE id = {call_id}"
    )
    .update()
    .await?;

    Ok(())
}

/// False when the answer was already closed by someone else.
async fn finish(id: i64, status: &str, error_code: Option<&str>) -> laravel::Result<bool> {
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

    db::query!("INSERT INTO message_fts(rowid, content) SELECT id, content FROM messages WHERE id = {id}")
        .insert()
        .await?;

    Ok(true)
}

#[derive(db::FromRow)]
struct CutAnswer {
    chat_id: i64,
    question_id: i64,
    written: i64,
    model_id: i64,
    call_id: Option<i64>,
    sent: bool,
}

// A streaming answer that no task here writes was cut by a restart. It keeps its text and is billed for it.
pub async fn recover(live: Inject<Live>) -> laravel::Result<()> {
    let before = now_ms() - 15_000;
    let streaming = db::query!("SELECT id FROM messages WHERE status = 'streaming' AND created_at < {before}")
        .select_as::<i64>()
        .await?;

    for id in streaming.into_iter().filter(|id| !live.is_running(*id)) {
        db::transaction(async |_| {
            let cut: CutAnswer = db::query!(
                "SELECT m.chat_id, coalesce(m.parent_id, 0) AS question_id, length(m.content) AS written,
                   coalesce(m.model_id, 0) AS model_id, u.id AS call_id, coalesce(u.status = 'sent', 0) AS sent
                 FROM messages m LEFT JOIN usage_calls u ON u.message_id = m.id WHERE m.id = {id}"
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

            chats::publish_message(cut.chat_id, id).await
        })
        .await?;
    }

    Ok(())
}

async fn bill_cut(cut: &CutAnswer) -> laravel::Result<Option<(&'static str, Vec<Entry>)>> {
    let model_id = cut.model_id;
    let price: Option<Price> = db::query!(
        "SELECT input_pico, output_pico, cache_read_pico, cache_write_pico, long_after_tokens, long_multiplier
         FROM ai_models WHERE id = {model_id}"
    )
    .select_one_as()
    .await?;
    let usage = Usage {
        input_tokens: estimate_tokens(prompt_chars(cut.chat_id, cut.question_id).await?),
        output_tokens: estimate_tokens(usize::try_from(cut.written).unwrap_or(0)),
        ..Usage::default()
    };

    Ok(price.map(|price| ("estimated", price.entries(&usage))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_questions_in_a_row_become_one() {
        let turn = |role: &str, text: &str| (role.to_owned(), text.to_owned());

        assert_eq!(
            join_same_side(vec![turn("user", "a"), turn("user", "b"), turn("assistant", "c")]),
            vec![turn("user", "a\n\nb"), turn("assistant", "c")]
        );
    }

    #[test]
    fn several_answers_share_the_money_left() {
        let mut left = 50_000;
        let shares: Vec<u64> = std::iter::repeat_with(|| {
            let share = answer_tokens(left);
            left -= share;

            share
        })
        .take(12)
        .collect();

        assert_eq!(shares[0], 16_666);
        assert!(shares.iter().sum::<u64>() <= 50_000);
        assert_eq!(answer_tokens(u64::MAX), u64::from(MAX_ANSWER_TOKENS));
    }
}
