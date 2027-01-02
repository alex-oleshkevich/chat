use std::time::{Duration, Instant};

use futures_util::StreamExt;
use laravel::ai::{
    self, Agent, Attachment, Event, FinishReason, Message, ProviderOptions, ReasoningEffort, ToolCall, ToolResult,
    Usage,
};
use laravel::db::{self, DatabaseError, ErrorKind};
use laravel::prelude::*;
use serde_json::json;
use tokio_util::sync::CancellationToken;

use super::ending::close_steps;
use super::history::{count_chars, history};
use super::rules::instructions;
use super::{ChatAgent, NothingFound, PICTURE_CHARS, Run, Silent, UsedUp};
use crate::actions::chats::{self, ChatEvent, Step};
use crate::actions::tools::{Desk, Labels, RUN_CODE};
use crate::actions::{choices, forms, loops, researches};
use crate::config::comparison::Comparison;
use crate::config::loops::Loops;
use crate::models::{AiModel, ProviderKind};
use crate::support::price::estimate_tokens;
use crate::support::turn;

/// How long a paid answer waits for a busy database.
const PATIENCE: Duration = Duration::from_secs(60);
const DRAFT_PIECE: usize = 160;
const CODE_CHARS: usize = 12_000;
const MAX_ANSWER_BYTES: usize = 2_000_000;
const THINKING_TOKENS_PER_SECOND: u64 = 60;
const ATTEMPTS: u32 = 3;
const MAX_STEPS: usize = 16;
/// Every step is one more of the free requests that everybody shares.
const FREE_STEPS: usize = 4;
const RESEARCH_STEPS: usize = 40;
const SEARCH_PAUSES: [Duration; 2] = [Duration::from_secs(5), Duration::from_secs(30)];
/// A research has nobody beside it to press stop when the provider falls silent.
const QUIET_SEARCH: Duration = Duration::from_secs(120);
const QUIET_REPORT: Duration = Duration::from_secs(180);
const ALOUD_RULES: &str = "\n\nThis is a conversation by voice: the person speaks, and your answer is read aloud to them. Talk \
     as a person does, in two or three short sentences, and go on only if they ask. Use no lists, tables, headings, links or \
     marks. The words of the person came through speech recognition, so guess what a strange word was meant to be. If they ask \
     for something to look at, make it with a tool and say in a few words what it is.";
const READS_ONLY_RULES: &str = "\n\nSeveral models answer this question side by side and the person chooses between them. Answer in \
     words. Here you can look things up and cannot make files, pictures or tasks, send or change anything. If the person wants \
     that, write what you can in words and say that it can be made after they switch the comparison off.";
const UNATTENDED_RULES: &str = "\n\nThis task runs by schedule and nobody watches it. The person sees only what you write at the \
     end, so always finish with the whole result in words, even when some pages or tools did not work.";
const FREE_RULES: &str = "\n\nThe plan of this person is used up, so pictures, videos, music, voice, search on the internet and tasks \
     by schedule do not work. If they ask for one, say so in one sentence and never pretend that it was done.";

#[derive(Default)]
pub(super) struct Outcome {
    pub(super) ending: Ending,
    /// The usage of every finished request to the model.
    pub(super) usage: Vec<Usage>,
    pub(super) served: Option<String>,
    pub(super) prompt_chars: usize,
    pub(super) answer_chars: usize,
    /// Letters written since the last finished request.
    pub(super) open_chars: usize,
    pub(super) thought_chars: usize,
    /// We stopped the last request ourselves, so nobody told what it cost.
    pub(super) cut: bool,
    pub(super) steps: i64,
    pub(super) responded: bool,
    pub(super) thinking_since: Option<Instant>,
    pub(super) thought_for: Duration,
    /// How many finished requests belong to earlier tries.
    pub(super) tried: usize,
    pub(super) guessed: bool,
}

impl Outcome {
    fn written(&self) -> usize {
        self.answer_chars + self.thought_chars
    }

    /// The last request, when nobody told what it took.
    pub(super) fn unfinished(&self, max_tokens: u32) -> Usage {
        let sent = self.usage[self.tried..]
            .last()
            .map_or(0, |usage| usage.input_tokens + usage.output_tokens);

        Usage {
            input_tokens: sent.max(estimate_tokens(self.prompt_chars)),
            output_tokens: (estimate_tokens(self.open_chars) + self.thought_for.as_secs() * THINKING_TOKENS_PER_SECOND)
                .min(u64::from(max_tokens)),
            ..Usage::default()
        }
    }

    /// The same work begins again, and what the broken request took is only guessed.
    pub(super) fn start_over(&mut self, max_tokens: u32) {
        self.stop_thinking();
        if self.responded {
            self.usage.push(self.unfinished(max_tokens));
            self.guessed = true;
        }
        self.tried = self.usage.len();
        self.responded = false;
        self.open_chars = 0;
        self.thought_chars = 0;
        self.thought_for = Duration::ZERO;
    }

    /// The steps the person sees go on, everything else begins anew.
    pub(super) fn next_stage(&self) -> Self {
        Self {
            steps: self.steps,
            ..Self::default()
        }
    }

    fn stop_thinking(&mut self) {
        if let Some(since) = self.thinking_since.take() {
            self.thought_for += since.elapsed();
        }
    }
}

#[derive(Default)]
pub(super) enum Ending {
    #[default]
    Cancelled,
    Finished(FinishReason),
    Failed(laravel::Error),
    /// The server went down too many times.
    Interrupted,
}

pub(super) async fn drive(run: &Run, cancel: &CancellationToken, mut outcome: Outcome) -> Outcome {
    outcome.ending = loop_attempts(run, cancel, &mut outcome)
        .await
        .unwrap_or_else(Ending::Failed);
    outcome.stop_thinking();

    outcome
}

/// What goes to the model.
pub(super) struct Told {
    instructions: String,
    messages: Vec<Message>,
    question: String,
    pictures: Vec<Attachment>,
}

impl Told {
    pub(super) fn chars(&self, run: &Run) -> usize {
        self.instructions.chars().count()
            + count_chars(&self.messages)
            + self.question.chars().count()
            + self.pictures.len() * PICTURE_CHARS
            + run.tool_chars
    }
}

impl Run {
    pub(super) async fn told(&self) -> laravel::Result<Told> {
        let research = self.research.as_deref();
        let instructions = match research {
            Some(research) if self.searches() => research.search_rules(),
            Some(research) => instructions(self.chat_id, false).await? + &research.report_rules(),
            None => {
                let mut text = instructions(self.chat_id, self.model.uses_tools).await?;
                if self.desk.aloud {
                    text.push_str(ALOUD_RULES);
                }
                if self.desk.reads_only {
                    text.push_str(READS_ONLY_RULES);
                }
                if self.desk.unattended {
                    text.push_str(UNATTENDED_RULES);
                }
                if self.free {
                    text.push_str(FREE_RULES);
                }

                text
            }
        };
        // A search needs most of its window for the pages. The rest of a long talk is a call of read_earlier away.
        let window = match (self.model.context_tokens, self.model.long_after_tokens) {
            (context, Some(long)) if self.searches() => Some(context.unwrap_or(long).min(long / 10 * 6)),
            (context, _) => context,
        };
        let mut messages = history(self.chat_id, self.question_id, self.model.sees_images, window).await?;
        let asked = messages.pop().or_abort(500)?;
        let mut question = asked.text() + &loops::to_compare(self.chat_id).await?;
        if let Some(research) = research
            && let Some(found) = researches::found(research).await?
        {
            if self.searches() {
                question = format!(
                    "{question}\n\nThis search was interrupted. Here is what you have already. Go on with what is missing.\n{found}"
                );
            } else {
                question = format!("{question}\n\n{found}{}", researches::REMINDER);
            }
        }

        Ok(Told {
            instructions,
            messages,
            question,
            pictures: asked.attachments().cloned().collect(),
        })
    }

    /// The model the person chose, whoever writes now.
    pub(super) async fn author_name(&self) -> laravel::Result<String> {
        let answer_id = self.answer_id;

        Ok(
            db::query!("SELECT coalesce(stands_in_for, model_name, '') FROM messages WHERE id = {answer_id}")
                .scalar::<String>()
                .await?
                .unwrap_or_default(),
        )
    }

    fn can_retry(&self, error: &laravel::Error, outcome: &Outcome, attempt: u32) -> Option<Duration> {
        if self.searches() {
            let pause = SEARCH_PAUSES.get(attempt as usize - 1).copied();

            return pause.filter(|_| can_retry(error) || error.is::<Silent>());
        }

        (can_retry(error) && !outcome.responded && attempt < ATTEMPTS && !self.out_of_time())
            .then(|| Duration::from_millis(600 * u64::from(attempt)))
    }

    /// Keeps what a search has taken so far, so a restart loses neither the price nor the time.
    async fn keep_count(&self, outcome: &Outcome) -> laravel::Result<()> {
        let Some(research) = self.research.as_deref().filter(|_| self.searches()) else {
            return Ok(());
        };
        let (call_id, raw) = (self.call_id, serde_json::to_string(&outcome.usage)?);
        let since = Instant::now();
        loop {
            let kept = async {
                db::query!("UPDATE usage_calls SET raw_usage = {raw} WHERE id = {call_id}")
                    .update()
                    .await?;

                researches::worked(research, self.started_at).await?;

                Ok::<_, laravel::Error>(())
            };
            match kept.await {
                Ok(()) => return Ok(()),
                Err(error) => wait_out(error, since).await?,
            }
        }
    }
}

async fn loop_attempts(run: &Run, cancel: &CancellationToken, outcome: &mut Outcome) -> laravel::Result<Ending> {
    let call_id = run.call_id;
    db::query!("UPDATE usage_calls SET status = 'sent' WHERE id = {call_id}")
        .update()
        .await?;
    let mut told = run.told().await?;

    for attempt in 1.. {
        outcome.prompt_chars = told.chars(run);
        if run.research.is_some() {
            choices::available(run.model.id).await?;
        } else if !run.free {
            AiModel::pick(Some(run.model.id)).await?;
        }
        let agent = ChatAgent {
            instructions: told.instructions.clone(),
            model_name: run.model.name.clone(),
            desk: run.desk.clone(),
        };
        let (tools, labels) = if run.model.uses_tools && !run.reports() {
            if run.free {
                run.desk.free_tools(run.model.sees_images).await?
            } else {
                run.desk.tools(run.model.sees_images).await?
            }
        } else {
            (ai::Tools::new(), Labels::new())
        };
        let price = run.model.price();
        let guard = Run {
            prior_nano: outcome.usage.iter().map(|usage| price.cost_nano(usage)).sum(),
            prompt_tokens: estimate_tokens(outcome.prompt_chars),
            ..run.clone()
        };
        let mut prompt = agent
            .prompt(told.question.as_str())
            .messages(told.messages.clone())
            .provider(run.model.target()?)
            .model(run.model.slug.as_str())
            .timeout(if run.desk.unattended { 9.hours() } else { 2.hours() })
            .max_steps(match run.free {
                true => FREE_STEPS,
                false if run.searches() => RESEARCH_STEPS,
                false => MAX_STEPS,
            })
            .repair_unknown_tools(true)
            .tools(tools)
            .prepare_step(move |step| {
                let guard = guard.clone();
                async move { guard.fit(step).await }
            });
        for picture in &told.pictures {
            prompt = prompt.attach(picture.clone());
        }
        if run.thinks_long() {
            prompt = prompt.reasoning(ReasoningEffort::High);
        } else if run.reports() && run.model.thinks && run.model.kind != ProviderKind::Anthropic {
            // Thoughts take the same tokens as the report.
            prompt = prompt.reasoning(ReasoningEffort::Low);
        }
        if !run.counts_itself() {
            prompt = prompt.max_tokens(run.max_tokens);
        }
        let caches = match run.model.kind {
            ProviderKind::Anthropic => Some("anthropic"),
            ProviderKind::Openrouter if run.model.slug.starts_with("anthropic/") => Some("openai_compatible"),
            _ => None,
        };
        if let Some(provider) = caches {
            prompt = prompt.provider_options(ProviderOptions::new().set(
                provider,
                "cache_control",
                json!({ "type": "ephemeral" }),
            ));
        }

        let error = match write(run, cancel, prompt.stream(), outcome, labels).await {
            Err(error) => error,
            Ok(ending) => return Ok(ending),
        };
        let Some(pause) = run.can_retry(&error, outcome, attempt) else {
            return Err(error);
        };
        tracing::warn!(%error, attempt, "provider failed, retrying");
        if run.searches() {
            outcome.start_over(run.max_tokens);
            close_steps(run.answer_id).await?;
            run.keep_count(outcome).await?;
        }
        tokio::select! {
            () = cancel.cancelled() => return Ok(Ending::Cancelled),
            () = tokio::time::sleep(pause) => {}
        }
        if run.searches() {
            told = run.told().await?;
        }
    }

    unreachable!("the loop returns on its last attempt")
}

struct Writer<'a> {
    run: &'a Run,
    labels: Labels,
    buffer: String,
    written: usize,
    /// The bytes the answer had before this writer.
    before: Option<i64>,
    /// The length of a piece whose saving failed, and may have happened all the same.
    doubt: Option<usize>,
    flushed_at: Option<Instant>,
    /// The call making an artifact now and its words not shown yet.
    draft: Option<(String, String)>,
}

impl Writer<'_> {
    fn due(&self) -> Duration {
        self.flushed_at
            .map_or(Duration::ZERO, |at| self.run.flush_every().saturating_sub(at.elapsed()))
    }

    async fn step(
        &self,
        outcome: &mut Outcome,
        call_id: &str,
        tool: &str,
        title: &str,
        status: &str,
        detail: Option<serde_json::Value>,
    ) -> laravel::Result<()> {
        outcome.steps += 1;
        let tool = self.labels.get(tool).map_or(tool, String::as_str);
        let (chat_id, id, seq) = (self.run.chat_id, self.run.answer_id, outcome.steps);
        let sealed = detail.as_ref().map(ToString::to_string);

        let title = title.replace('\0', "");

        let since = Instant::now();
        loop {
            let saved = turn::write(async |_| {
                let row = db::query!(
                    "INSERT INTO message_steps (message_id, call_id, seq, tool, title, status, detail)
                     VALUES ({id}, {call_id}, {seq}, {tool}, {title}, {status}, {sealed})
                     ON CONFLICT (message_id, call_id) DO UPDATE SET
                       detail = CASE WHEN message_steps.status = 'asking' AND excluded.status = 'running'
                         THEN message_steps.detail ELSE excluded.detail END,
                       status = CASE WHEN message_steps.status = 'asking' AND excluded.status = 'running'
                         THEN message_steps.status ELSE excluded.status END,
                       title = CASE WHEN excluded.title = '' THEN message_steps.title ELSE excluded.title END
                     RETURNING seq, title, status"
                )
                .select_one()
                .await?
                .or_abort(500)?;
                let step = Step {
                    call_id: call_id.to_owned(),
                    seq: row.try_get("seq")?,
                    tool: tool.to_owned(),
                    title: row.try_get("title")?,
                    status: row.try_get("status")?,
                    detail: None,
                };

                // A finished step may have brought pictures, sources or artifacts, which only the whole message shows.
                if step.status == "running" {
                    chats::publish(chat_id, &ChatEvent::Step { id, step }).await
                } else {
                    chats::publish_message(chat_id, id).await
                }
            })
            .await;
            match saved {
                Ok(()) => return Ok(()),
                Err(error) => wait_out(error, since).await?,
            }
        }
    }

    async fn show_draft(&mut self, delta: &str) -> laravel::Result<()> {
        let Some((call_id, words)) = &mut self.draft else {
            return Ok(());
        };
        words.push_str(delta);
        if words.len() < DRAFT_PIECE {
            return Ok(());
        }
        let event = ChatEvent::Draft {
            id: self.run.answer_id,
            call_id: call_id.clone(),
            text: words.clone(),
        };

        match chats::publish(self.run.chat_id, &event).await {
            // The words go out with the next piece.
            Err(error) if passes(&error) => Ok(()),
            published => {
                words.clear();

                published
            }
        }
    }

    /// Saves the words while more of them come. A busy database leaves them for the next time.
    async fn tick(&mut self) -> laravel::Result<()> {
        match self.save().await {
            Err(error) if passes(&error) => Ok(()),
            saved => saved,
        }
    }

    /// Saves the words when nothing comes after them.
    async fn flush(&mut self) -> laravel::Result<()> {
        let since = Instant::now();
        loop {
            match self.save().await {
                Ok(()) => return Ok(()),
                Err(error) => wait_out(error, since).await?,
            }
        }
    }

    async fn save(&mut self) -> laravel::Result<()> {
        if self.buffer.is_empty() {
            return Ok(());
        }

        self.flushed_at = Some(Instant::now());
        let (chat_id, id) = (self.run.chat_id, self.run.answer_id);
        let before = match self.before {
            Some(before) => before,
            None => stored_bytes(id).await?,
        };
        self.before = Some(before);
        // A connection lost at the commit may have kept the words.
        if let Some(piece) = self.doubt {
            if stored_bytes(id).await? >= before + i64::try_from(self.written + piece)? {
                self.written += piece;
                self.buffer.drain(..piece);
            }
            self.doubt = None;
            if self.buffer.is_empty() {
                return Ok(());
            }
        }

        let text = self.buffer.clone();
        let saved = db::transaction(async |_| {
            db::query!("UPDATE messages SET content = content || {text} WHERE id = {id}")
                .update()
                .await?;

            chats::publish(chat_id, &ChatEvent::Delta { id, text: text.clone() }).await
        })
        .await;
        match saved {
            Ok(()) => {
                self.written += self.buffer.len();
                self.buffer.clear();
            }
            Err(_) => self.doubt = Some(self.buffer.len()),
        }

        saved
    }
}

async fn stored_bytes(answer_id: i64) -> laravel::Result<i64> {
    let bytes = db::query!("SELECT octet_length(content) FROM messages WHERE id = {answer_id}")
        .scalar::<i64>()
        .await?;

    Ok(bytes.unwrap_or(0))
}

/// A busy lock, a deadlock and a server that is away pass by themselves.
pub(super) fn passes(error: &laravel::Error) -> bool {
    error.downcast_ref::<DatabaseError>().is_some_and(|error| {
        // A server that restarts refuses connections for a while, and the pool runs dry waiting for it.
        error.is_lost_connection()
            || matches!(error, DatabaseError::Io(_) | DatabaseError::PoolTimedOut)
            || error
                .as_server_error()
                .is_some_and(|server| server.kind == ErrorKind::Deadlock || server.code.as_deref() == Some("55P03"))
    })
}

/// Lets a paid answer wait for the database. Any other error would only cost more.
pub async fn wait_out(error: laravel::Error, since: Instant) -> laravel::Result<()> {
    if !passes(&error) || since.elapsed() >= PATIENCE {
        return Err(error);
    }
    tracing::warn!(%error, "the database is busy, trying again");
    tokio::time::sleep(Duration::from_millis(200)).await;

    Ok(())
}

pub(super) fn output_chars(result: &ToolResult) -> usize {
    let pictures = match &result.output {
        ai::ToolOutput::Content(parts) => parts
            .iter()
            .filter(|part| matches!(part, ai::ContentPart::Attachment(_)))
            .count(),
        _ => 0,
    };

    result.output.as_text().chars().count() + pictures * PICTURE_CHARS
}

/// The words that tell a person what this step is about.
fn title_of(call: &ToolCall) -> String {
    ["title", "query", "url", "note", "prompt", "name", "text"]
        .iter()
        .find_map(|key| call.arguments[*key].as_str())
        .unwrap_or_default()
        .chars()
        .take(300)
        .collect()
}

fn detail_of(desk: &Desk, result: &ToolResult) -> Option<serde_json::Value> {
    if let Some(card) = desk.drawn.take(&result.id) {
        return Some(json!({ "card": card }));
    }
    if result.name == RUN_CODE {
        let all = |text: &str| text.chars().take(CODE_CHARS).collect::<String>();
        let answer = result.output.as_text();
        let said = serde_json::from_str::<serde_json::Value>(&answer)
            .ok()
            .and_then(|answer| answer["printed"].as_str().map(ToOwned::to_owned))
            .unwrap_or(answer);

        return Some(
            json!({ "code": all(result.arguments["code"].as_str().unwrap_or_default()), "output": all(&said) }),
        );
    }
    if result.name == forms::TOOL && result.is_ok() {
        return Some(json!({ "form": result.arguments }));
    }
    let short = |text: String| text.chars().take(2_000).collect::<String>();
    let text = short(result.output.as_text());

    Some(json!({ "input": short(result.arguments.to_string()), "output": text }))
}

async fn write(
    run: &Run,
    cancel: &CancellationToken,
    mut stream: ai::Stream<String>,
    outcome: &mut Outcome,
    labels: Labels,
) -> laravel::Result<Ending> {
    let mut writer = Writer {
        run,
        labels,
        buffer: String::new(),
        written: 0,
        before: None,
        doubt: None,
        flushed_at: None,
        draft: None,
    };
    let mut ending = Ending::Finished(FinishReason::Stop);
    let mut failure = None;
    let patience = match &run.research {
        Some(_) if run.searches() => Some(QUIET_SEARCH),
        Some(_) => Some(QUIET_REPORT),
        None if run.desk.unattended => Some(*Loops::current().patience),
        None => run.desk.reads_only.then(|| *Comparison::current().patience),
    };
    let (mut heard_at, mut at_work) = (tokio::time::Instant::now(), 0_usize);

    loop {
        tokio::select! {
            biased;
            () = cancel.cancelled() => {
                // The request is on its way, so stopping it does not return the money for the question.
                outcome.responded = true;
                ending = Ending::Cancelled;
                break;
            }
            () = tokio::time::sleep(writer.due()), if !writer.buffer.is_empty() => writer.tick().await?,
            event = stream.next() => {
              if run.research.is_some() || run.desk.unattended {
                  heard_at = tokio::time::Instant::now();
              }
              match event {
                // The words of the one who searches are for nobody.
                Some(Ok(Event::TextDelta { delta, .. })) if run.searches() => {
                    outcome.responded = true;
                    outcome.stop_thinking();
                    outcome.open_chars += delta.chars().count();
                }
                Some(Ok(Event::TextDelta { delta, .. })) => {
                    outcome.responded = true;
                    outcome.stop_thinking();
                    let count = delta.chars().count();
                    if outcome.answer_chars > 0 && outcome.open_chars == 0 {
                        writer.buffer.push_str("\n\n");
                    }
                    outcome.answer_chars += count;
                    outcome.open_chars += count;
                    writer.buffer.push_str(&delta.replace('\0', ""));

                    let too_long =
                        run.counts_itself() && estimate_tokens(outcome.written()) > u64::from(run.max_tokens);
                    if too_long || writer.written + writer.buffer.len() > MAX_ANSWER_BYTES {
                        outcome.cut = true;
                        ending = Ending::Finished(FinishReason::Length);
                        break;
                    }
                }
                Some(Ok(Event::ReasoningStart { .. })) => {
                    outcome.responded = true;
                    outcome.thinking_since.get_or_insert_with(Instant::now);
                    let since = Instant::now();
                    while let Err(error) = chats::publish(run.chat_id, &ChatEvent::Thinking { id: run.answer_id }).await {
                        wait_out(error, since).await?;
                    }
                }
                Some(Ok(Event::ReasoningDelta { delta, .. })) => {
                    outcome.thought_chars += delta.chars().count();
                    if run.counts_itself() && estimate_tokens(outcome.written()) > u64::from(run.max_tokens) {
                        outcome.cut = true;
                        ending = Ending::Finished(FinishReason::Length);
                        break;
                    }
                }
                Some(Ok(Event::StepFinish(step))) => {
                    outcome.responded = true;
                    outcome.served = Some(step.model);
                    outcome.usage.push(step.usage);
                    outcome.open_chars = 0;
                    ending = Ending::Finished(step.finish_reason);
                    if run.searches() {
                        outcome.thought_chars = 0;
                        run.keep_count(outcome).await?;
                    }
                }
                Some(Ok(Event::ToolInputStart { id, tool_name })) => {
                    outcome.responded = true;
                    outcome.stop_thinking();
                    writer.flush().await?;
                    writer.step(outcome, &id, &tool_name, "", "running", None).await?;
                    writer.draft = (tool_name == "create_artifact").then(|| (id, String::new()));
                }
                Some(Ok(Event::ToolInputDelta { delta, .. })) => {
                    outcome.open_chars += delta.chars().count();
                    writer.show_draft(&delta).await?;
                }
                Some(Ok(Event::ToolCall(call))) => {
                    at_work += 1;
                    writer.step(outcome, &call.id, &call.name, &title_of(&call), "running", None).await?;
                }
                Some(Ok(Event::ToolResult { result, preliminary: false })) => {
                    at_work = at_work.saturating_sub(1);
                    let status = if result.is_ok() { "done" } else { "failed" };
                    writer.step(outcome, &result.id, &result.name, "", status, detail_of(&run.desk, &result)).await?;
                }
                Some(Ok(_)) => {}
                Some(Err(error)) => {
                    failure = Some(error);
                    break;
                }
                None => break,
              }
            },
            // In a comparison only the first word is waited for.
            () = tokio::time::sleep_until(heard_at + patience.unwrap_or_default()),
                if patience.is_some()
                    && at_work == 0
                    && !(run.desk.reads_only && !run.desk.unattended && outcome.responded) => {
                failure = Some(Silent.into());
                break;
            }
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

pub(super) fn failure_code(error: &laravel::Error) -> &'static str {
    if error.is::<UsedUp>() {
        return "used_up";
    }
    if error.is::<NothingFound>() {
        return "nothing_found";
    }
    if error.is::<ai::RateLimited>() {
        return "rate_limited";
    }
    if error.is::<ai::InsufficientCredits>() {
        return "no_credit";
    }

    let refusal = error.downcast_ref::<ai::ProviderError>();
    match refusal.map(|error| error.status) {
        // OpenRouter answers so when the key has spent its own limit, whatever is left on the account.
        Some(Some(403)) if refusal.is_some_and(|error| error.message.contains("limit exceeded")) => "no_credit",
        Some(Some(401 | 403)) => "key_rejected",
        Some(Some(402)) => "no_credit",
        Some(Some(404)) => "model_missing",
        Some(Some(400 | 413 | 422)) => "request_rejected",
        _ => "provider_down",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_waits_for_a_database_that_restarts() {
        let refused = DatabaseError::Io(std::io::ErrorKind::ConnectionRefused.into());

        assert!(passes(&refused.into()));
        assert!(passes(&DatabaseError::PoolTimedOut.into()));
        assert!(!passes(&DatabaseError::PoolClosed.into()));
    }

    #[test]
    fn a_key_without_money_is_not_a_wrong_key() {
        let refused = |message: &str| ai::ProviderError::new("openrouter", Some(403), message, false).into();

        assert_eq!(failure_code(&refused("Key limit exceeded (total limit).")), "no_credit");
        assert_eq!(failure_code(&refused("This key is disabled.")), "key_rejected");
    }
}
