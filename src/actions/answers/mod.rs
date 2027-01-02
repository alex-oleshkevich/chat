mod bill;
mod ending;
mod history;
mod recovery;
mod research;
mod rules;
mod writing;

use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{Duration, Instant};

use laravel::ai::{self, Agent, Usage};
use laravel::container::Inject;
use laravel::prelude::*;
use laravel::{db, lang, task};
use tokio_util::sync::CancellationToken;

use crate::actions::chats::{self, ChatEvent, Depth};
use crate::actions::researches::{self, Research};
use crate::actions::tools::Desk;
use crate::actions::{budgets, cards, charges, connections, free, loops, own_keys, queue};
use crate::config::loops::Loops;
use crate::models::{AiModel, Job, ProviderKind, Seat, User};
use crate::support::clock::now_ms;
use crate::support::live::Live;
use crate::support::price::estimate_tokens;
use crate::support::turn;
use bill::{answer_tokens, open_call};
use ending::wrap_up;
use history::prompt_chars;
use research::{begin_research, conduct, is_research};
use writing::{Ending, Outcome, drive, failure_code};

pub use history::earlier;
pub use recovery::recover;
pub(super) use writing::wait_out;

const FLUSH_EVERY: Duration = Duration::from_millis(33);
/// Several answers write at once, and every piece of text is a transaction.
const FLUSH_BESIDE_EVERY: Duration = Duration::from_millis(100);
const MAX_ANSWER_TOKENS: u32 = 32_000;
const LEAST_ANSWER_TOKENS: u64 = 500;
const FAIR_ANSWER_TOKENS: u64 = 4_000;
const PICTURE_CHARS: usize = 4_000;
/// The descriptions of our own tools, which go with every request.
const TOOL_CHARS: usize = 10_000 + cards::ABOUT.len();

/// The conditions of one answer.
#[derive(Clone)]
pub struct Terms {
    pub web: bool,
    /// The most it may cost. Without it a share of the money left.
    pub most_nano: Option<i64>,
    pub kind: &'static str,
    /// The person listens to the answer and does not see it.
    pub aloud: bool,
    /// Nothing may leave the service or stay in it.
    pub rehearsal: bool,
    /// What the person chose for a research. It counts only when the question asks for one.
    pub research: researches::Asked,
    /// The answer may look things up and change nothing.
    pub reads_only: bool,
    /// The person knows that a free model answers if their plan is used up.
    pub free: bool,
    /// The model the chat keeps while a free one answers instead of it.
    pub stands_for: Option<i64>,
}

impl Terms {
    pub fn chat(web: bool) -> Self {
        Self {
            aloud: false,
            web,
            most_nano: None,
            kind: "text",
            rehearsal: false,
            research: researches::Asked::default(),
            reads_only: false,
            free: false,
            stands_for: None,
        }
    }
}

#[derive(Debug)]
struct UsedUp;

impl std::error::Error for UsedUp {}

impl std::fmt::Display for UsedUp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the money for this answer is used up")
    }
}

#[derive(Debug)]
struct Silent;

impl std::error::Error for Silent {}

impl std::fmt::Display for Silent {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the model said nothing for too long")
    }
}

#[derive(Debug)]
struct NothingFound;

impl std::error::Error for NothingFound {}

impl std::fmt::Display for NothingFound {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the search has brought no sources")
    }
}

pub struct ChatAgent {
    pub instructions: String,
    pub model_name: String,
    pub desk: Desk,
}

#[ai::agent]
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
    /// The next questions of the chat go to this one.
    chosen_id: i64,
    depth: Depth,
    markup: i64,
    max_tokens: u32,
    tool_chars: usize,
    hold_nano: Arc<AtomicI64>,
    desk: Desk,
    /// Costs nothing and must stay so.
    free: bool,
    asked_at: i64,
    /// Set for both stages: the search, which has an errand on its desk, and the report.
    research: Option<Arc<Research>>,
    started_at: i64,
    /// What earlier tries of the same call have cost, and how long the prompt of this one is.
    prior_nano: i64,
    prompt_tokens: u64,
}

impl Run {
    pub fn answer_id(&self) -> i64 {
        self.answer_id
    }

    /// Whether another try would begin too late for the run of a task: a second silence would keep it, and all that
    /// wait behind it, past ten minutes.
    fn out_of_time(&self) -> bool {
        let waited = u128::try_from(now_ms() - self.started_at).unwrap_or(0);

        self.desk.unattended && waited > Loops::current().patience.as_millis() / 4
    }

    fn flush_every(&self) -> Duration {
        if self.desk.reads_only {
            FLUSH_BESIDE_EVERY
        } else {
            FLUSH_EVERY
        }
    }

    /// The person has waited since this moment when the question stood in a line first.
    pub fn asked_at(self, moment: Option<i64>) -> Self {
        Self {
            asked_at: moment.unwrap_or(self.asked_at),
            ..self
        }
    }

    // Such servers refuse a request whose limit does not fit the model, and their models do not tell their size.
    fn counts_itself(&self) -> bool {
        self.model.kind == ProviderKind::Compatible && self.model.max_output_tokens.is_none()
    }

    fn searches(&self) -> bool {
        self.desk.errand.is_some()
    }

    fn reports(&self) -> bool {
        self.research.is_some() && !self.searches()
    }
}

pub async fn begin(
    user: &User,
    seat: &Seat,
    chat_id: i64,
    question_id: i64,
    model: AiModel,
    terms: Terms,
) -> laravel::Result<Run> {
    chats::ensure_idle(chat_id).await?;
    let kind = terms.kind;
    let run = if is_research(question_id).await? {
        begin_research(user, seat, chat_id, question_id, model, terms.research).await?
    } else {
        open(
            weigh(user, seat, chat_id, question_id, model, terms, 1).await?,
            kind,
            None,
        )
        .await?
    };
    chats::publish_message(chat_id, question_id).await?;
    chats::publish_message(chat_id, run.answer_id).await?;
    lead(&run).await?;

    Ok(run)
}

/// Makes this answer the end of the open branch.
pub(super) async fn lead(run: &Run) -> laravel::Result<()> {
    let (chat_id, answer_id, model_id, now) = (run.chat_id, run.answer_id, run.chosen_id, now_ms());
    db::query!(
        "UPDATE chats SET head_id = {answer_id}, model_id = {model_id}, updated_at = {now} WHERE id = {chat_id}"
    )
    .update()
    .await?;

    chats::publish(chat_id, &ChatEvent::Head { id: answer_id }).await
}

/// Counts what an answer may cost and refuses it when there is no money. `parts` is how many answers share the money left.
pub(super) async fn weigh(
    user: &User,
    seat: &Seat,
    chat_id: i64,
    question_id: i64,
    model: AiModel,
    terms: Terms,
    parts: i64,
) -> laravel::Result<Run> {
    let free = terms.stands_for.is_some();
    let model = if free {
        model
    } else {
        own_keys::prefer(user.id, model).await?
    };
    let chosen_id = terms.stands_for.unwrap_or(model.id);
    let (depth, temporary) = db::query!(
        "SELECT m.depth, c.temporary FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = {question_id}"
    )
    .select_one_as::<(Depth, bool)>()
    .await?
    .or_abort(404)?;
    // Long thoughts take more than a free model gives.
    let depth = if free { Depth::Usual } else { depth };

    // The real count is only known at the end, and some languages take more tokens than the estimate.
    let words = prompt_chars(
        chat_id,
        question_id,
        model.sees_images,
        model.uses_tools,
        model.context_tokens,
    )
    .await?
        + loops::to_compare(chat_id).await?.chars().count();
    let desk = Desk {
        user: user.clone(),
        seat: seat.clone(),
        chat_id,
        answer_id: 0,
        web: terms.web,
        errand: None,
        temporary,
        rehearsal: terms.rehearsal,
        reads_only: terms.reads_only,
        unattended: terms.kind == "loop",
        aloud: terms.aloud,
        room: chats::is_room(chat_id).await?,
        sessions: Arc::default(),
        drawn: Arc::default(),
        papers: Arc::default(),
    };
    let tool_chars = if model.uses_tools {
        TOOL_CHARS + connections::weight(&desk).await?
    } else {
        0
    };
    let input_tokens = estimate_tokens(words + tool_chars) * 3 / 2;
    let markup = charges::markup(terms.kind, &model).await?;
    let mut room = if free {
        budgets::Room::free()
    } else {
        budgets::room(user, &model, markup).await?
    };
    room.nano /= parts;
    // The rest of the money is for the searches and pictures of this very answer.
    let share = match terms.most_nano {
        Some(most) if model.uses_tools => most.min(room.nano / 3),
        Some(most) => most.min(room.nano),
        None => room.nano / 3,
    };
    let affordable = match terms.most_nano {
        Some(most) => {
            let all = model.price().affordable_output(input_tokens, room.nano.min(most));

            model
                .price()
                .affordable_output(input_tokens, share)
                .max(all.min(FAIR_ANSWER_TOKENS))
                .min(u64::from(MAX_ANSWER_TOKENS))
        }
        None => answer_tokens(model.price().affordable_output(input_tokens, room.nano)),
    };
    if affordable < LEAST_ANSWER_TOKENS {
        if parts > 1 && room.nano > 0 {
            laravel::abort!(
                409,
                "{}",
                lang::get!("There is not enough left to ask all these models. Choose fewer or lighter ones.")
            );
        }
        if room.status == 402
            && room.nano > 0
            && !model.is_default
            && AiModel::pick(None)
                .await?
                .price()
                .affordable_output(input_tokens, room.nano)
                >= LEAST_ANSWER_TOKENS
        {
            laravel::abort!(
                409,
                "{}",
                lang::get!("This model takes more than you have left. Choose a lighter one.")
            );
        }
        if room.status == 402
            && !model.on_own_key
            && terms.free
            && let Some(spare) = free::model(user.id, chat_id).await?
        {
            let terms = Terms {
                stands_for: Some(model.id),
                ..terms
            };

            return Box::pin(weigh(user, seat, chat_id, question_id, spare, terms, 1)).await;
        }
        laravel::abort!(room.status, "{}", room.refusal);
    }
    let output_tokens = model
        .max_output_tokens
        .and_then(|most| u64::try_from(most).ok())
        .map_or(affordable, |most| affordable.min(most));
    let once = model.price().cost_nano(&Usage {
        input_tokens,
        output_tokens,
        ..Usage::default()
    });
    // An answer with tools asks the model several times, so it may use a larger share of the money left.
    let hold = if model.uses_tools {
        once.saturating_mul(4).min(share).max(once)
    } else {
        once
    };

    Ok(Run {
        chat_id,
        question_id,
        answer_id: 0,
        call_id: 0,
        model,
        chosen_id,
        depth,
        markup,
        max_tokens: u32::try_from(output_tokens).unwrap_or(MAX_ANSWER_TOKENS),
        tool_chars,
        // Even a free step wants something to be held.
        hold_nano: Arc::new(AtomicI64::new(hold.max(1))),
        desk,
        free,
        asked_at: 0,
        research: None,
        started_at: 0,
        prior_nano: 0,
        prompt_tokens: 0,
    })
}

/// One of the answers of a comparison.
#[derive(Clone, Copy)]
pub(super) struct Place {
    pub comparison_id: i64,
    pub number: i64,
}

/// Sets the money aside and creates the empty answer.
pub(super) async fn open(run: Run, call_kind: &str, place: Option<Place>) -> laravel::Result<Run> {
    let answer_id = place_answer(&run.desk.user, run.chat_id, run.question_id, &run.model, place).await?;
    let desk = Desk {
        answer_id,
        ..run.desk.clone()
    };
    let (funding, hold) = if run.free {
        ("free", 0)
    } else {
        (run.model.funding(), run.hold_nano.load(Ordering::Relaxed))
    };
    let call_id = open_call(&desk, &run.model, ("chat", call_kind), funding, hold, run.markup).await?;
    queue::turned(run.chat_id).await?;

    Ok(Run {
        answer_id,
        call_id,
        desk,
        asked_at: now_ms(),
        started_at: now_ms(),
        ..run
    })
}

async fn place_answer(
    user: &User,
    chat_id: i64,
    question_id: i64,
    model: &AiModel,
    place: Option<Place>,
) -> laravel::Result<i64> {
    let (user_id, now) = (user.id, now_ms());
    let (comparison_id, number) = (
        place.map(|place| place.comparison_id),
        place.map_or(0, |place| place.number),
    );

    db::query!(
        "INSERT INTO messages (chat_id, user_id, parent_id, role, content, status, model_id, model_name, comparison_id, place, created_at)
         VALUES ({chat_id}, {user_id}, {question_id}, 'assistant', '', 'streaming', {model.id}, {model.name}, {comparison_id}, {number}, {now})
         RETURNING id"
    )
    .insert_returning_id()
    .await?
    .or_abort(500)
}

// Detached from the request: a client that hangs up after the commit must not leave an answer nobody writes.
pub async fn launch<T, R, W>(work: W) -> laravel::Result<T>
where
    T: Send + 'static,
    R: IntoIterator<Item = Run, IntoIter: Send> + Send + 'static,
    W: Future<Output = laravel::Result<(T, R)>> + Send + 'static,
{
    task::spawn(async move {
        let (value, runs) = work.await?;

        for run in runs {
            let live: Inject<Live> = laravel::resolve().await?;
            let cancel = live.started(run.answer_id);

            task::background(async move {
                let (run, outcome) = if run.research.is_some() {
                    conduct(run, Outcome::default(), &live, &cancel).await
                } else {
                    answer(run, &cancel).await
                };

                wrap_up(&run, outcome, &live).await
            })?;
        }

        Ok(value)
    })
    .await?
}

async fn answer(run: Run, cancel: &CancellationToken) -> (Run, Outcome) {
    let outcome = drive(&run, cancel, Outcome::default()).await;

    match stand_in(&run, &outcome).await {
        Ok(Some(spare)) => {
            let outcome = drive(&spare, cancel, Outcome::default()).await;

            (spare, outcome)
        }
        Ok(None) => (run, outcome),
        Err(error) => {
            tracing::warn!(%error, "no model could stand in");

            (run, outcome)
        }
    }
}

/// The same answer given to another model, when the chosen one fell silent before its first word.
async fn stand_in(run: &Run, outcome: &Outcome) -> laravel::Result<Option<Run>> {
    let Ending::Failed(error) = &outcome.ending else {
        return Ok(None);
    };
    // In a comparison another model under this name would only repeat its neighbour.
    if run.desk.reads_only || outcome.responded || failure_code(error) == "request_rejected" {
        return Ok(None);
    }
    if run.out_of_time() {
        return Ok(None);
    }
    let job = if run.free { Job::Free } else { Job::Chat };
    let Some(spare) = run.model.stand_in(job).await? else {
        return Ok(None);
    };
    let spare = own_keys::prefer(run.desk.user.id, spare).await?;
    let does_the_same = spare.funding() == run.model.funding()
        && spare.sees_images >= run.model.sees_images
        && spare.uses_tools >= run.model.uses_tools;
    if !does_the_same {
        return Ok(None);
    }
    let input_tokens = estimate_tokens(outcome.prompt_chars) * 3 / 2;
    // The money was set aside for a model that may be much cheaper.
    let hold = run
        .hold_at_least(spare.price().cost_nano(&Usage {
            input_tokens,
            output_tokens: FAIR_ANSWER_TOKENS,
            ..Usage::default()
        }))
        .await?;
    let affordable = spare.price().affordable_output(input_tokens, hold);
    if affordable < LEAST_ANSWER_TOKENS {
        return Ok(None);
    }
    let own_limit = spare.max_output_tokens.and_then(|most| u32::try_from(most).ok());
    let max_tokens = u32::try_from(affordable)
        .unwrap_or(u32::MAX)
        .min(own_limit.unwrap_or(u32::MAX))
        .min(run.max_tokens);
    tracing::warn!(%error, failed = run.model.slug, spare = spare.slug, "another model stands in");

    let (chat_id, answer_id, call_id, absent) = (run.chat_id, run.answer_id, run.call_id, &run.model.name);
    let since = Instant::now();
    loop {
        let named = turn::write(async |_| {
            db::query!(
                "UPDATE messages SET model_id = {spare.id}, model_name = {spare.name}, stands_in_for = {absent} WHERE id = {answer_id}"
            )
            .update()
            .await?;
            db::query!(
                "UPDATE usage_calls SET provider_kind = {spare.kind}, provider_name = {spare.provider_name},
                   model_slug = {spare.slug}, model_name = {spare.name} WHERE id = {call_id}"
            )
            .update()
            .await?;

            chats::publish_message(chat_id, answer_id).await
        })
        .await;
        match named {
            Ok(()) => break,
            Err(error) => wait_out(error, since).await?,
        }
    }

    Ok(Some(Run {
        model: spare,
        max_tokens,
        ..run.clone()
    }))
}
