use std::sync::atomic::Ordering;
use std::time::Instant;

use laravel::ai::{self, Message, PendingStep, ReasoningEffort, Usage};
use laravel::db;
use laravel::prelude::*;

use super::history::prompt_chars;
use super::recovery::CutAnswer;
use super::research::old_pages;
use super::writing::{Ending, Outcome, output_chars, wait_out};
use super::{FAIR_ANSWER_TOKENS, LEAST_ANSWER_TOKENS, MAX_ANSWER_TOKENS, Run, TOOL_CHARS, UsedUp};
use crate::actions::chats::Depth;
use crate::actions::tools::Desk;
use crate::actions::{budgets, loops, researches};
use crate::models::{AiModel, ProviderKind};
use crate::support::clock::now_ms;
use crate::support::price::{Entry, Price, estimate_tokens};
use crate::support::turn;

/// Thoughts are a part of the answer. With less room than this they can take all of it and leave no words.
const THINKING_ANSWER_TOKENS: u64 = 16_000;
/// A research carries its older pages no further than this.
const RESEARCH_CHARS: usize = 240_000;

impl Run {
    /// Keeps a long run inside the money held for it. When little is left it asks for more, then goes on without tools,
    /// and stops before a request that cannot be paid.
    pub(super) async fn fit(&self, step: PendingStep) -> laravel::Result<PendingStep> {
        if step.is_first() && !self.searches() {
            return Ok(self.leave_room_for_words(step, self.max_tokens));
        }
        let price = self.model.price();
        let spent = self.prior_nano + step.steps.iter().map(|done| price.cost_nano(&done.usage)).sum::<i64>();
        let last = step.steps.last().map_or(self.prompt_tokens, |done| {
            done.usage.input_tokens + done.usage.output_tokens
        });
        let fresh = step
            .messages
            .iter()
            .rev()
            .take_while(|message| message.tool_results_iter().next().is_some())
            .flat_map(|message| message.tool_results_iter())
            .map(output_chars)
            .sum();
        let input_tokens = last + estimate_tokens(fresh) * 3 / 2;
        let (step, input_tokens) = if self.searches() {
            self.drop_old_pages(step, input_tokens)
        } else {
            (step, input_tokens)
        };
        let with_answer = |output_tokens| {
            spent.saturating_add(price.cost_nano(&Usage {
                input_tokens,
                output_tokens,
                ..Usage::default()
            }))
        };
        if self.thinks_long() {
            self.hold_at_least(with_answer(THINKING_ANSWER_TOKENS)).await?;
        }
        let hold = self.hold_at_least(with_answer(FAIR_ANSWER_TOKENS)).await?;
        let left = price.affordable_output(input_tokens, hold - spent);
        if left < LEAST_ANSWER_TOKENS {
            return Err(UsedUp.into());
        }
        let enough = left >= FAIR_ANSWER_TOKENS && !step.is_final();
        let most = u32::try_from(left).unwrap_or(u32::MAX).min(self.max_tokens);

        let step = if self.counts_itself() {
            step
        } else {
            step.with_max_tokens(Some(most))
        };
        let step = self.leave_room_for_words(step, most);
        Ok(if enough { step } else { step.without_any_tools() })
    }

    pub(super) fn thinks_long(&self) -> bool {
        self.depth != Depth::Usual && self.model.thinks && !self.reports()
    }

    fn leave_room_for_words(&self, step: PendingStep, most: u32) -> PendingStep {
        if !self.model.thinks || self.counts_itself() || u64::from(most) >= THINKING_ANSWER_TOKENS {
            return step;
        }

        // Anthropic refuses an answer with less room than its older models are given to think.
        step.with_reasoning(match self.model.kind {
            ProviderKind::Anthropic => ReasoningEffort::ProviderDefault,
            _ => ReasoningEffort::Low,
        })
    }

    /// The pages of a long research do not fit together, and every step pays for all of them again. What was learned from
    /// them stays in the findings. Some models take several times more for a long prompt, so it never gets there.
    fn drop_old_pages(&self, step: PendingStep, input_tokens: u64) -> (PendingStep, u64) {
        let size = |messages: &[Message]| -> usize {
            messages
                .iter()
                .flat_map(Message::tool_results_iter)
                .map(|result| result.output.as_text().chars().count())
                .sum()
        };
        let count = |tokens: Option<i64>| tokens.and_then(|tokens| usize::try_from(tokens).ok());
        // Half of what the model can read, with about three letters in a token.
        let most_chars = RESEARCH_CHARS.min(count(self.model.context_tokens).map_or(usize::MAX, |all| all / 2 * 3));
        let most_tokens = count(self.model.long_after_tokens).map_or(u64::MAX, |long| long as u64 / 10 * 8);
        let before = size(&step.messages);
        let tokens_with = |chars: usize| input_tokens.saturating_sub((before - chars) as u64 / 4);
        let fits = |chars: usize| chars < most_chars && tokens_with(chars) < most_tokens;
        if fits(before) {
            return (step, input_tokens);
        }

        let unread = step
            .messages
            .iter()
            .rev()
            .take_while(|message| message.tool_results_iter().next().is_some())
            .count();
        let mut kept = ai::prune_messages(&step.messages, &old_pages(unread + 4));
        if !fits(size(&kept)) {
            kept = ai::prune_messages(&step.messages, &old_pages(unread));
        }
        let left = tokens_with(size(&kept));

        (step.replace_history(kept), left)
    }

    pub(super) async fn hold_at_least(&self, nano: i64) -> laravel::Result<i64> {
        let held = self.hold_nano.load(Ordering::Relaxed);
        if held >= nano {
            return Ok(held);
        }
        let (call_id, more) = (self.call_id, nano - held);

        let since = Instant::now();
        let grown = loop {
            let grown = turn::write(async |_| {
                let mut room = match researches::free(self.answer_id).await? {
                    Some(free) => free * 1000 / self.markup,
                    None => budgets::room(&self.desk.user, &self.model, self.markup).await?.nano,
                };
                if let Some(left) = loops::left_in_run(self.answer_id).await? {
                    room = room.min(left);
                }
                if room < more {
                    return Ok(false);
                }
                db::query!("UPDATE usage_calls SET hold_nano = {nano} WHERE id = {call_id}")
                    .update()
                    .await?;

                Ok(true)
            })
            .await;
            match grown {
                Ok(grown) => break grown,
                Err(error) => wait_out(error, since).await?,
            }
        };
        if !grown {
            return Ok(held);
        }
        self.hold_nano.store(nano, Ordering::Relaxed);

        Ok(nano)
    }
}

// One answer takes a third of the money left, so several chats can run at once and still fit the limit together.
pub(super) fn answer_tokens(affordable: u64) -> u64 {
    (affordable / 3)
        .max(affordable.min(FAIR_ANSWER_TOKENS))
        .min(u64::from(MAX_ANSWER_TOKENS))
}

pub(super) async fn open_call(
    desk: &Desk,
    model: &AiModel,
    (origin, kind): (&str, &str),
    funding: &str,
    hold: i64,
    markup: i64,
) -> laravel::Result<i64> {
    let (workspace_id, user_id, chat_id, answer_id) =
        (desk.seat.workspace_id, desk.user.id, desk.chat_id, desk.answer_id);
    let now = now_ms();

    db::query!(
        "INSERT INTO usage_calls (workspace_id, user_id, chat_id, message_id, origin, funding, kind, provider_kind,
           provider_name, model_slug, model_name, status, hold_nano, markup_permille, is_research, created_at)
         VALUES ({workspace_id}, {user_id}, {chat_id}, {answer_id}, {origin}, {funding}, {kind}, {model.kind},
           {model.provider_name}, {model.slug}, {model.name}, 'held', {hold}, {markup},
           EXISTS (SELECT 1 FROM researches WHERE answer_id = {answer_id}), {now}) RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)
}

/// What the model took. The last request may have to be guessed.
fn taken(run: &Run, outcome: &Outcome) -> Option<(&'static str, Vec<Usage>)> {
    if !outcome.responded && outcome.usage.is_empty() {
        return None;
    }

    let mut usage = outcome.usage.clone();
    // A run that stopped by itself had no request on its way.
    let ended = match &outcome.ending {
        Ending::Finished(_) => true,
        Ending::Failed(error) => error.is::<UsedUp>(),
        Ending::Cancelled | Ending::Interrupted => false,
    };
    let known = ended && !outcome.cut && usage.iter().any(|usage| usage.input_tokens > 0);
    let complete = known || !outcome.responded;
    if !complete {
        usage.push(outcome.unfinished(run.max_tokens));
    }

    Some((
        if complete && !outcome.guessed {
            "computed"
        } else {
            "estimated"
        },
        usage,
    ))
}

/// Closes the line of this call in the bill.
pub(super) async fn pay(run: &Run, outcome: &Outcome, label: &str) -> laravel::Result<()> {
    let (call_id, served, price) = (run.call_id, &outcome.served, run.model.price());
    let raw = serde_json::to_string(&outcome.usage)?;
    let bill = taken(run, outcome).map(|(source, usage)| {
        let entries = usage.iter().flat_map(|usage| price.entries(usage)).collect();

        (source, entries)
    });
    charge(call_id, label, bill).await?;
    db::query!("UPDATE usage_calls SET raw_usage = {raw}, model_served = {served} WHERE id = {call_id}")
        .update()
        .await?;

    Ok(())
}

pub(super) async fn charge(call_id: i64, label: &str, bill: Option<(&'static str, Vec<Entry>)>) -> laravel::Result<()> {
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

pub(super) async fn bill_cut(cut: &CutAnswer) -> laravel::Result<Option<(&'static str, Vec<Entry>)>> {
    let model_id = cut.model_id;
    let price: Option<Price> = db::query!(
        "SELECT input_pico, output_pico, cache_read_pico, cache_write_pico, long_after_tokens, long_multiplier
         FROM ai_models WHERE id = {model_id}"
    )
    .select_one_as()
    .await?;
    let (uses_tools, context) =
        match db::query!("SELECT uses_tools, context_tokens FROM ai_models WHERE id = {model_id}")
            .select_one()
            .await?
        {
            Some(row) => (row.try_get("uses_tools")?, row.try_get("context_tokens")?),
            None => (false, None),
        };
    let words = prompt_chars(cut.chat_id, cut.question_id, false, uses_tools, context).await?;
    let usage = Usage {
        input_tokens: estimate_tokens(words + if uses_tools { TOOL_CHARS } else { 0 }),
        output_tokens: estimate_tokens(usize::try_from(cut.written).unwrap_or(0)),
        ..Usage::default()
    };

    Ok(price.map(|price| ("estimated", price.entries(&usage))))
}

#[cfg(test)]
mod tests {
    use super::*;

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
