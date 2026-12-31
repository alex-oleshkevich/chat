use aws_lc_rs::hmac;
use laravel::http::{Method, client};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{crypt, db, lang};
use serde_json::{Value, json};

use crate::actions::plans::{self, Plan, Subscription};
use crate::config::paddle::Paddle;
use crate::support::clock::now_ms;
use crate::support::turn;

const SKEW_SECONDS: i64 = 300;

pub fn is_signed(secret: &str, header: &str, body: &[u8], now: i64) -> bool {
    let part = |name: &'static str| {
        header
            .split(';')
            .filter_map(move |part| part.strip_prefix(name)?.strip_prefix('='))
    };
    let Some(sent_at) = part("ts").next() else {
        return false;
    };
    let fresh = sent_at
        .parse::<i64>()
        .is_ok_and(|sent| (now - sent).abs() <= SKEW_SECONDS);
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret.as_bytes());
    let message = [sent_at.as_bytes(), b":", body].concat();

    !secret.is_empty()
        && fresh
        && part("h1")
            .filter_map(from_hex)
            .any(|signature| hmac::verify(&key, &message, &signature).is_ok())
}

fn from_hex(text: &str) -> Option<Vec<u8>> {
    if !text.is_ascii() || !text.len().is_multiple_of(2) {
        return None;
    }

    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).ok())
        .collect()
}

/// The checkout runs in the browser, so the account it pays for travels sealed.
pub fn buyer(user_id: i64) -> laravel::Result<String> {
    crypt::encrypt_string(&user_id.to_string())
}

fn read_buyer(data: &Value) -> Option<i64> {
    let sealed = data["custom_data"]["buyer"].as_str()?;

    crypt::decrypt_string(sealed).ok()?.parse().ok()
}

fn moment(value: &Value) -> Option<i64> {
    Some(value.as_str()?.parse::<Timestamp>().ok()?.as_millisecond())
}

async fn plan_of(data: &Value) -> laravel::Result<Option<Plan>> {
    let price = data["items"][0]["price"]["id"].as_str().unwrap_or_default();

    db::query!("SELECT * FROM plans WHERE paddle_price = {price}")
        .select_one_as()
        .await
}

/// The plan of the price. A subscriber keeps a price the plan has since left, so theirs is found by the subscription.
async fn plan_for(data: &Value, user_id: i64, paddle_id: Option<&str>) -> laravel::Result<Option<Plan>> {
    if let Some(plan) = plan_of(data).await? {
        return Ok(Some(plan));
    }
    let known = plans::standing(user_id)
        .await?
        .in_paddle
        .filter(|subscription| paddle_id.is_some() && subscription.paddle_id.as_deref() == paddle_id);

    match known {
        Some(subscription) => Ok(Some(plans::find(subscription.plan_id).await?)),
        None => Ok(None),
    }
}

pub async fn take(event: &Value) -> laravel::Result<()> {
    let data = &event["data"];
    match event["event_type"].as_str().unwrap_or_default() {
        "transaction.completed" => paid(data).await,
        "adjustment.created" | "adjustment.updated" => returned(data).await,
        kind if kind.starts_with("subscription.") => {
            subscribed(data, moment(&event["occurred_at"]).unwrap_or_default()).await
        }
        _ => Ok(()),
    }
}

#[derive(db::FromRow)]
struct Before {
    paddle_id: Option<String>,
    period_start: i64,
    shift_nano: i64,
    name: String,
    inside_nano: i64,
}

/// The period that is paid for. A failed renewal already names the next one.
fn paid_period(state: &str, start: i64, end: i64, now: i64, known: Option<i64>) -> (i64, i64) {
    if state != "past_due" || end <= now {
        return (start, end);
    }
    let month_before = || {
        let start = Timestamp::from_millisecond(start).ok()?.in_tz("UTC").ok()?;

        Some(start.checked_sub(1.months()).ok()?.timestamp().as_millisecond())
    };

    (
        known
            .filter(|known| *known < start)
            .or_else(month_before)
            .unwrap_or(start),
        start,
    )
}

/// How the volume of the new plan differs until the next payment. A larger plan is paid for the rest of the period and gives
/// only that part, a smaller one returns no money and leaves the volume that was paid for.
fn shift(from: i64, to: i64, (start, end): (i64, i64), at: i64) -> i64 {
    if to <= from {
        return from - to;
    }
    let (passed, whole) = ((at - start).clamp(0, end - start), (end - start).max(1));

    -i64::try_from(i128::from(to - from) * i128::from(passed) / i128::from(whole)).unwrap_or(0)
}

async fn subscribed(data: &Value, occurred_at: i64) -> laravel::Result<()> {
    turn::write(async |_| write_down(data, occurred_at).await).await
}

async fn write_down(data: &Value, occurred_at: i64) -> laravel::Result<()> {
    let paddle_id = data["id"].as_str().unwrap_or_default();
    let known = db::query!("SELECT user_id FROM subscriptions WHERE paddle_id = {paddle_id}")
        .scalar::<i64>()
        .await?;
    let Some(user_id) = known.or_else(|| read_buyer(data)) else {
        tracing::warn!(paddle_id, "a Paddle subscription matches no account");
        return Ok(());
    };
    let Some(plan) = plan_for(data, user_id, Some(paddle_id)).await? else {
        tracing::warn!(paddle_id, "a Paddle subscription matches no plan");
        return Ok(());
    };
    if plan.hidden
        && db::query!(
            "SELECT 1 FROM subscriptions WHERE paddle_id = {paddle_id} AND plan_id = {plan.id} AND state <> 'ended'"
        )
        .scalar::<i64>()
        .await?
        .is_none()
    {
        tracing::error!(paddle_id, "Paddle subscription to hidden plan needs reconciliation");
        laravel::abort!(409, "Unexpected subscription to hidden plan");
    }
    let state = match data["status"].as_str().unwrap_or_default() {
        "active" | "trialing" => "active",
        "past_due" => "past_due",
        _ => "ended",
    };
    let now = now_ms();
    let (start, end) = (
        moment(&data["current_billing_period"]["starts_at"]).unwrap_or(now),
        moment(&data["current_billing_period"]["ends_at"]).unwrap_or(now),
    );
    let ends = data["scheduled_change"]["action"] == "cancel";
    let customer = data["customer_id"].as_str();
    let before: Option<Before> = db::query!(
        "SELECT s.paddle_id, s.period_start, s.shift_nano, p.name, p.inside_nano FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id WHERE s.user_id = {user_id} AND s.state <> 'ended'"
    )
    .select_one_as()
    .await?;
    let same = before
        .as_ref()
        .filter(|before| before.paddle_id.as_deref() == Some(paddle_id));
    let (start, end) = paid_period(state, start, end, now, same.map(|before| before.period_start));
    let shift = same.filter(|before| before.period_start == start).map_or(0, |before| {
        before.shift_nano + shift(before.inside_nano, plan.inside_nano, (start, end), occurred_at)
    });

    // Paddle does not promise the order of its letters, and an old one must not undo a new one.
    // The end of another, older subscription must not close the one that replaced it.
    let changed = db::query!(
        "INSERT INTO subscriptions (user_id, plan_id, source, state, period_start, period_end, ends, paddle_id,
           paddle_customer, shift_nano, occurred_at, created_at)
         VALUES ({user_id}, {plan.id}, 'paddle', {state}, {start}, {end}, {ends}, {paddle_id}, {customer}, {shift}, {occurred_at}, {now})
         ON CONFLICT (user_id) DO UPDATE SET plan_id = excluded.plan_id, source = 'paddle', state = excluded.state,
           period_start = excluded.period_start, period_end = excluded.period_end, ends = excluded.ends,
           shift_nano = excluded.shift_nano, cancel_asked = subscriptions.cancel_asked AND subscriptions.paddle_id IS NOT DISTINCT FROM excluded.paddle_id,
           paddle_id = excluded.paddle_id, paddle_customer = excluded.paddle_customer, occurred_at = excluded.occurred_at
         WHERE subscriptions.occurred_at <= excluded.occurred_at
           AND (subscriptions.paddle_id IS NOT DISTINCT FROM excluded.paddle_id OR excluded.state <> 'ended')"
    )
    .insert()
    .await?;
    if changed.rows_affected() == 0 {
        return Ok(());
    }

    let what = match (&before, state) {
        (Some(_), "ended") => "ended",
        (None, "active") => "chosen",
        (Some(before), _) if before.name != plan.name => "changed",
        (_, "past_due") => "unpaid",
        _ => return Ok(()),
    };

    plans::note(user_id, what, Some(&plan.name)).await
}

async fn paid(data: &Value) -> laravel::Result<()> {
    let paddle_id = data["id"].as_str().unwrap_or_default();
    let subscription = data["subscription_id"].as_str();
    let known = db::query!("SELECT user_id FROM subscriptions WHERE paddle_id = {subscription}")
        .scalar::<i64>()
        .await?;
    let Some(user_id) = known.or_else(|| read_buyer(data)) else {
        tracing::warn!(paddle_id, "a Paddle payment matches no account");
        return Ok(());
    };
    let plan = plan_for(data, user_id, subscription).await?;
    if let Some(hidden) = plan.as_ref().filter(|plan| plan.hidden)
        && db::query!("SELECT 1 FROM subscriptions WHERE paddle_id={subscription} AND plan_id={hidden.id} AND user_id={user_id} AND state<>'ended'")
            .scalar::<i64>().await?.is_none()
    {
        tracing::error!(paddle_id, "Paddle payment for hidden plan needs reconciliation");
        laravel::abort!(409, "Unexpected payment for hidden plan");
    }
    let plan_id = plan.as_ref().map(|plan| plan.id);
    let totals = &data["details"]["payout_totals"];
    let cents = |name: &str| {
        totals[name]
            .as_str()
            .and_then(|cents| cents.parse::<i64>().ok())
            .unwrap_or(0)
    };
    let (total, tax, fee) = (cents("total"), cents("tax"), cents("fee"));
    let at = moment(&data["billed_at"]).unwrap_or_else(now_ms);

    db::query!(
        "INSERT INTO payments (user_id, plan_id, paddle_id, total_cents, tax_cents, fee_cents, created_at)
         VALUES ({user_id}, {plan_id}, {paddle_id}, {total}, {tax}, {fee}, {at}) ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

/// Money that went back to a person, or came back to us when Paddle won a dispute.
async fn returned(data: &Value) -> laravel::Result<()> {
    let sign = match data["action"].as_str().unwrap_or_default() {
        "refund" | "chargeback" => -1,
        "chargeback_reverse" => 1,
        _ => return Ok(()),
    };
    // A chargeback that was won becomes "reversed" and gets a letter of its own.
    if !matches!(data["status"].as_str(), Some("approved" | "reversed")) {
        return Ok(());
    }
    let (paddle_id, payment) = (data["id"].as_str().unwrap_or_default(), data["transaction_id"].as_str());
    let totals = &data["payout_totals"];
    let cents = |amount: &Value| amount.as_str().and_then(|cents| cents.parse::<i64>().ok()).unwrap_or(0);
    let (total, tax) = (sign * cents(&totals["total"]), sign * cents(&totals["tax"]));
    let fee = sign * cents(&totals["fee"]) + cents(&totals["chargeback_fee"]["amount"]);
    let at = moment(&data["created_at"]).unwrap_or_else(now_ms);

    db::query!(
        "INSERT INTO payments (user_id, plan_id, paddle_id, total_cents, tax_cents, fee_cents, created_at)
         SELECT user_id, plan_id, {paddle_id}, {total}, {tax}, {fee}, {at} FROM payments WHERE paddle_id = {payment}
         ON CONFLICT DO NOTHING"
    )
    .insert()
    .await?;

    Ok(())
}

async fn ask(method: Method, path: &str, body: &Value) -> laravel::Result<Value> {
    let paddle = Paddle::current();
    let url = format!("{}{path}", paddle.api());
    let request = if method == Method::PATCH {
        client::patch(url)
    } else {
        client::post(url)
    };
    let answer = request.token(&paddle.api_key).json(body).ensure_successful().await;

    match answer {
        Ok(answer) => Ok(answer.json()?),
        Err(error) => {
            tracing::error!(%error, path, "Paddle refused a request");
            laravel::abort!(
                502,
                "{}",
                lang::get!("The payment service did not accept this. Try again in a minute.")
            );
        }
    }
}

fn address(subscription: &Subscription) -> laravel::Result<&str> {
    subscription.paddle_id.as_deref().or_abort(404)
}

/// The answer of Paddle carries its own time, because its later letters are compared with it.
async fn told(data: &Value) -> laravel::Result<()> {
    subscribed(data, moment(&data["updated_at"]).unwrap_or_else(now_ms)).await
}

pub async fn change(subscription: &Subscription, plan: &Plan) -> laravel::Result<()> {
    if plan.hidden {
        laravel::abort!(404);
    }
    let price = plan.paddle_price.as_deref().or_abort(409)?;
    let now = plans::find(subscription.plan_id).await?;
    // Money back for a smaller plan would also return what is already spent.
    let mode = if plan.price_cents > now.price_cents {
        "prorated_immediately"
    } else {
        "do_not_bill"
    };
    let body = json!({ "items": [{ "price_id": price, "quantity": 1 }], "proration_billing_mode": mode });
    let answer = ask(
        Method::PATCH,
        &format!("/subscriptions/{}", address(subscription)?),
        &body,
    )
    .await?;

    told(&answer["data"]).await
}

pub async fn end(subscription: &Subscription) -> laravel::Result<()> {
    let path = format!("/subscriptions/{}/cancel", address(subscription)?);
    // A lapsed one would be asked for the money until the unpaid period is over, so it ends at once.
    let lapsed =
        subscription.state == "past_due" && now_ms() >= subscription.period_end.saturating_add(plans::GRACE_MS);
    let from = if lapsed { "immediately" } else { "next_billing_period" };
    let answer = ask(Method::POST, &path, &json!({ "effective_from": from })).await?;

    told(&answer["data"]).await
}

pub async fn go_on(subscription: &Subscription) -> laravel::Result<()> {
    let path = format!("/subscriptions/{}", address(subscription)?);
    let answer = ask(Method::PATCH, &path, &json!({ "scheduled_change": null })).await?;

    told(&answer["data"]).await
}

/// Ends the subscriptions of people who left, until Paddle confirms.
pub async fn end_abandoned() -> laravel::Result<()> {
    let left: Vec<Subscription> = db::query!(
        "SELECT * FROM subscriptions WHERE cancel_asked AND source = 'paddle' AND state <> 'ended' AND NOT ends"
    )
    .select_as()
    .await?;
    for subscription in left {
        if let Err(error) = end(&subscription).await {
            tracing::error!(%error, "a subscription of a deleted account is still not cancelled");
        }
    }

    Ok(())
}

/// The page of Paddle with receipts and the card.
pub async fn portal(subscription: &Subscription) -> laravel::Result<String> {
    let customer = subscription.paddle_customer.as_deref().or_abort(404)?;
    let body = json!({ "subscription_ids": [address(subscription)?] });
    let answer = ask(Method::POST, &format!("/customers/{customer}/portal-sessions"), &body).await?;

    answer["data"]["urls"]["general"]["overview"]
        .as_str()
        .map(str::to_owned)
        .or_abort(502)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_fresh_letter_with_the_right_signature_is_taken() {
        let key = hmac::Key::new(hmac::HMAC_SHA256, b"pdl_secret");
        let signature: String = hmac::sign(&key, b"1000:{}")
            .as_ref()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let header = format!("ts=1000;h1=00ff;h1={signature}");

        assert!(is_signed("pdl_secret", &header, b"{}", 1100));
        assert!(!is_signed("pdl_secret", &header, b"{ }", 1100));
        assert!(!is_signed("pdl_secret", &header, b"{}", 9000));
        assert!(!is_signed("other", &header, b"{}", 1100));
        assert!(!is_signed("", "ts=1000", b"{}", 1000));
    }
}
