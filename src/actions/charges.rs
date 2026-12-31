use laravel::prelude::*;
use laravel::{db, lang};

use crate::actions::{budgets, loops, researches};
use crate::models::{AiModel, Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

/// Money set aside for one paid call that is not a chat answer. It must be closed with `paid` or `free`.
pub struct Hold {
    call_id: i64,
    nano: i64,
}

pub struct Work<'a> {
    pub user: &'a User,
    pub seat: &'a Seat,
    pub chat_id: Option<i64>,
    pub message_id: Option<i64>,
    pub origin: &'static str,
    pub kind: &'static str,
}

/// How many thousandths of its cost this kind of work takes from the plan. An own key is paid by its owner.
pub async fn markup(kind: &str, model: &AiModel) -> laravel::Result<i64> {
    if model.on_own_key {
        return Ok(1000);
    }

    markup_of(kind).await
}

pub async fn markup_of(kind: &str) -> laravel::Result<i64> {
    db::query!("SELECT permille FROM markups WHERE kind = CASE {kind} WHEN 'loop' THEN 'text' ELSE {kind} END")
        .scalar::<i64>()
        .await?
        .or_abort(500)
}

/// Refuses what costs more than the person, the service or the run of a task has left.
pub async fn check(work: &Work<'_>, model: &AiModel, nano: i64) -> laravel::Result<()> {
    let checked = fits(work, model, nano).await;
    if let (Err(error), Some(answer_id)) = (&checked, work.message_id)
        && error.status().is_client_error()
    {
        loops::keep_reason(answer_id, &error.to_string()).await?;
    }

    checked
}

async fn fits(work: &Work<'_>, model: &AiModel, nano: i64) -> laravel::Result<()> {
    // A research has its money set aside already, and the plan counts it as spent.
    if let Some(answer_id) = work.message_id
        && let Some(free) = researches::free(answer_id).await?
    {
        if free * 1000 / markup(work.kind, model).await? < nano {
            laravel::abort!(409, "{}", lang::get!("The money for this research is used up."));
        }
        return Ok(());
    }
    let room = budgets::room(work.user, model, markup(work.kind, model).await?).await?;
    if room.nano < nano {
        laravel::abort!(room.status, "{}", room.refusal_of(nano));
    }
    if let Some(answer_id) = work.message_id
        && loops::left_in_run(answer_id).await?.is_some_and(|left| left < nano)
    {
        laravel::abort!(
            409,
            "{}",
            lang::get!("This would cost more than one run of a task may spend.")
        );
    }

    Ok(())
}

pub async fn hold(work: &Work<'_>, model: &AiModel, nano: i64) -> laravel::Result<Hold> {
    let Work {
        user,
        seat,
        chat_id,
        message_id,
        origin,
        kind,
    } = *work;
    let (workspace_id, user_id, now) = (seat.workspace_id, user.id, now_ms());
    let funding = model.funding();
    let markup = markup(kind, model).await?;

    check(work, model, nano).await?;
    let call_id = turn::write(async |_| {
        fits(work, model, nano).await?;

        db::query!(
            "INSERT INTO usage_calls (workspace_id, user_id, chat_id, message_id, origin, funding, kind, provider_kind,
               provider_name, model_slug, model_name, status, hold_nano, markup_permille, is_research, created_at)
             VALUES ({workspace_id}, {user_id}, {chat_id}, {message_id}, {origin}, {funding}, {kind}, {model.kind},
               {model.provider_name}, {model.slug}, {model.name}, 'sent', {nano}, {markup},
               EXISTS (SELECT 1 FROM researches WHERE answer_id = {message_id}), {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)
    })
    .await?;

    Ok(Hold { call_id, nano })
}

/// Computers take their money from the same volume as everything else.
pub async fn hold_computer(user_id: i64, nano: i64) -> laravel::Result<Hold> {
    let (markup, now) = (markup_of("computer").await?, now_ms());

    let call_id = turn::write(async |_| {
        let room = budgets::room_in_plan(user_id, markup).await?;
        if room.nano < nano {
            laravel::abort!(room.status, "{}", room.refusal_of(nano));
        }

        db::query!(
            "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug,
               model_name, status, hold_nano, markup_permille, created_at)
             SELECT workspace_id, id, 'tool', 'platform_key', 'computer', 'fly', 'Fly', 'sprite', 'Fly Sprites', 'sent', {nano},
               {markup}, {now} FROM users WHERE id = {user_id} RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)
    })
    .await?;

    Ok(Hold { call_id, nano })
}

impl Hold {
    pub fn id(&self) -> i64 {
        self.call_id
    }

    pub fn resume(call_id: i64, nano: i64) -> Self {
        Self { call_id, nano }
    }

    /// `cost` is what the provider reported. Without it the money set aside is the price.
    pub async fn paid(self, meter: &str, quantity: i64, cost: Option<i64>) -> laravel::Result<i64> {
        self.settle("ok", meter, quantity, cost).await
    }

    /// The work did not come out. What the provider billed for it is paid all the same.
    pub async fn failed(self, outcome: &str, meter: &str, cost: Option<i64>) -> laravel::Result<()> {
        match cost.filter(|cost| *cost > 0) {
            Some(cost) => self.settle(outcome, meter, 0, Some(cost)).await.map(drop),
            None => self.free(outcome).await,
        }
    }

    async fn settle(self, outcome: &str, meter: &str, quantity: i64, cost: Option<i64>) -> laravel::Result<i64> {
        let (call_id, now) = (self.call_id, now_ms());
        let (nano, source) = cost.map_or((self.nano, "estimated"), |cost| (cost, "provider"));

        turn::write(async |_| {
            let closed = db::query!(
                "UPDATE usage_calls SET status = 'settled', outcome = {outcome}, cost_nano = {nano}, cost_source = {source},
                   finished_at = {now} WHERE id = {call_id} AND status = 'sent'"
            )
            .update()
            .await?;
            if closed > 0 {
                db::query!(
                    "INSERT INTO usage_entries (call_id, seq, meter, quantity, amount_nano, created_at)
                     VALUES ({call_id}, 0, {meter}, {quantity}, {nano}, {now})"
                )
                .insert()
                .await?;
            }

            Ok(())
        })
        .await?;

        Ok(nano)
    }

    pub async fn free(self, outcome: &str) -> laravel::Result<()> {
        let (call_id, now) = (self.call_id, now_ms());

        db::query!(
            "UPDATE usage_calls SET status = 'void', outcome = {outcome}, finished_at = {now}
             WHERE id = {call_id} AND status = 'sent'"
        )
        .update()
        .await?;

        Ok(())
    }
}

const ABANDONED_MS: i64 = 30 * 60 * 1000;

/// Closes calls that a restart cut off. The provider was already asked, so the service pays and the person does not.
/// Videos in the making are watched by their own clock.
pub async fn release_abandoned() -> laravel::Result<()> {
    let (now, before) = (now_ms(), now_ms() - ABANDONED_MS);
    turn::write(async |_| {
    db::query!(
        "UPDATE usage_calls SET outcome = 'interrupted', finished_at = {now},
           status = CASE funding WHEN 'own_key' THEN 'void' ELSE 'settled' END,
           cost_nano = CASE funding WHEN 'own_key' THEN NULL ELSE hold_nano END,
           cost_source = CASE funding WHEN 'own_key' THEN NULL ELSE 'estimated' END,
           funding = CASE funding WHEN 'platform_key' THEN 'house' ELSE funding END
         WHERE status = 'sent' AND origin <> 'chat' AND created_at < {before}
           AND NOT (origin = 'research' AND EXISTS (SELECT 1 FROM research_reserves r WHERE r.answer_id = usage_calls.message_id))
           AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.call_id = usage_calls.id AND v.status = 'making')"
    )
    .update()
    .await?;
    db::query!(
        "UPDATE model_trials SET cost_nano = hold_nano, cost_source = 'estimated'
         WHERE cost_nano IS NULL AND created_at < {before}"
    )
    .update()
    .await?;

    Ok(())
    })
    .await
}
