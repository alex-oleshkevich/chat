use aws_lc_rs::hmac;
use laravel::http::{Method, client};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{crypt, db};
use serde_json::{Value, json};

use super::{Checkout, Gateway, Mode, News, Paid, Returned, Sites, State, Subscribed, Terms, Words, refused};
use crate::actions::plans::Plan;
use crate::config::paddle::Paddle;
use crate::models::User;
use crate::support::clock::now_ms;

/// Paddle takes 5 % and 50 cents.
pub const TERMS: Terms = Terms {
    rate_permille: 1000,
    fee_permille: 50,
    fee_cents: 50,
};

pub const WORDS: Words = Words {
    seller: "Paddle, our seller of record",
    terms: "Payments are taken by Paddle, which is the seller of record and adds the taxes of your country.",
    work: "sells the plans, takes the payment",
};

pub const SITES: Sites = Sites {
    styles: "https://cdn.paddle.com https://sandbox-cdn.paddle.com",
    scripts: "https://cdn.paddle.com",
    frames: "https://buy.paddle.com https://sandbox-buy.paddle.com",
};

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

pub fn mode() -> Mode {
    let paddle = Paddle::current();

    match (paddle.takes_payments(), paddle.client_token.starts_with("live_")) {
        (false, _) => Mode::Off,
        (_, false) => Mode::Test,
        (_, true) => Mode::Live,
    }
}

pub fn checkout(user: &User, plan: &Plan) -> laravel::Result<Checkout> {
    Ok(Checkout::Window {
        token: Paddle::current().client_token,
        price: plan.paddle_price.clone().or_abort(409)?,
        buyer: buyer(user.id)?,
        email: user.email.clone(),
    })
}

fn moment(value: &Value) -> Option<i64> {
    Some(value.as_str()?.parse::<Timestamp>().ok()?.as_millisecond())
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

fn cents(value: &Value) -> i64 {
    value.as_str().and_then(|cents| cents.parse().ok()).unwrap_or(0)
}

async fn plan_of(data: &Value) -> laravel::Result<Option<i64>> {
    let price = data["items"][0]["price"]["id"].as_str().unwrap_or_default();

    db::query!("SELECT id FROM plans WHERE paddle_price = {price}")
        .scalar()
        .await
}

pub async fn read(event: &Value) -> laravel::Result<Vec<News>> {
    let data = &event["data"];
    let news = match event["event_type"].as_str().unwrap_or_default() {
        "transaction.completed" => Some(News::Paid(paid(data).await?)),
        "adjustment.created" | "adjustment.updated" => returned(data).map(News::Returned),
        kind if kind.starts_with("subscription.") => Some(News::Subscribed(
            subscribed(data, moment(&event["occurred_at"]).unwrap_or_default()).await?,
        )),
        _ => None,
    };

    Ok(news.into_iter().collect())
}

async fn subscribed(data: &Value, occurred_at: i64) -> laravel::Result<Subscribed> {
    let (now, period) = (now_ms(), &data["current_billing_period"]);

    Ok(Subscribed {
        id: text(&data["id"]),
        customer: data["customer_id"].as_str().map(str::to_owned),
        user_id: read_buyer(data),
        plan_id: plan_of(data).await?,
        state: match data["status"].as_str().unwrap_or_default() {
            "active" | "trialing" => State::Active,
            "past_due" => State::PastDue,
            _ => State::Ended,
        },
        period: Some((
            moment(&period["starts_at"]).unwrap_or(now),
            moment(&period["ends_at"]).unwrap_or(now),
        )),
        ends: data["scheduled_change"]["action"] == "cancel",
        settled: false,
        bought_at: moment(&data["created_at"]),
        occurred_at,
    })
}

async fn paid(data: &Value) -> laravel::Result<Paid> {
    let totals = &data["details"]["payout_totals"];

    Ok(Paid {
        id: text(&data["id"]),
        subscription: data["subscription_id"].as_str().map(str::to_owned),
        user_id: read_buyer(data),
        plan_id: plan_of(data).await?,
        total_cents: cents(&totals["total"]),
        tax_cents: cents(&totals["tax"]),
        fee_cents: cents(&totals["fee"]),
        rate_permille: TERMS.rate_permille,
        at: moment(&data["billed_at"]).unwrap_or_else(now_ms),
    })
}

/// Money that went back to a person, or came back to us when Paddle won a dispute.
fn returned(data: &Value) -> Option<Returned> {
    let sign = match data["action"].as_str().unwrap_or_default() {
        "refund" | "chargeback" => -1,
        "chargeback_reverse" => 1,
        _ => return None,
    };
    // A chargeback that was won becomes "reversed" and gets a letter of its own.
    if !matches!(data["status"].as_str(), Some("approved" | "reversed")) {
        return None;
    }
    let totals = &data["payout_totals"];

    Some(Returned {
        id: text(&data["id"]),
        payment: text(&data["transaction_id"]),
        total_cents: sign * cents(&totals["total"]),
        tax_cents: sign * cents(&totals["tax"]),
        fee_cents: sign * cents(&totals["fee"]) + cents(&totals["chargeback_fee"]["amount"]),
        at: moment(&data["created_at"]).unwrap_or_else(now_ms),
    })
}

async fn ask(method: Method, path: &str, body: &Value) -> laravel::Result<Value> {
    let paddle = Paddle::current();
    let url = format!("{}{path}", paddle.api());
    let request = match method {
        Method::GET => client::get(url),
        Method::PATCH => client::patch(url).json(body),
        _ => client::post(url).json(body),
    };

    match request.token(&paddle.api_key).ensure_successful().await {
        Ok(answer) => Ok(answer.json()?),
        Err(error) => Err(refused(&error.into(), Gateway::Paddle, path)),
    }
}

/// The answer of Paddle carries its own time, because its later letters are compared with it.
async fn told(answer: &Value) -> laravel::Result<Vec<News>> {
    let data = &answer["data"];
    let news = subscribed(data, moment(&data["updated_at"]).unwrap_or_else(now_ms)).await?;

    Ok(vec![News::Subscribed(news)])
}

pub async fn change(id: &str, now: &Plan, next: &Plan) -> laravel::Result<Vec<News>> {
    let price = next.paddle_price.as_deref().or_abort(409)?;
    // Money back for a smaller plan would also return what is already spent.
    let mode = if next.price_cents > now.price_cents {
        "prorated_immediately"
    } else {
        "do_not_bill"
    };
    let body = json!({ "items": [{ "price_id": price, "quantity": 1 }], "proration_billing_mode": mode });

    told(&ask(Method::PATCH, &format!("/subscriptions/{id}"), &body).await?).await
}

/// A subscription that is already cancelled cannot be cancelled again, and that is no error for us.
pub async fn cancel(id: &str, at_once: bool) -> laravel::Result<Vec<News>> {
    let from = if at_once { "immediately" } else { "next_billing_period" };
    let body = json!({ "effective_from": from });
    let answer = match ask(Method::POST, &format!("/subscriptions/{id}/cancel"), &body).await {
        Ok(answer) => answer,
        Err(error) => match ask(Method::GET, &format!("/subscriptions/{id}"), &Value::Null).await {
            Ok(now) if now["data"]["status"] == "canceled" || now["data"]["scheduled_change"]["action"] == "cancel" => {
                now
            }
            _ => return Err(error),
        },
    };

    told(&answer).await
}

pub async fn go_on(id: &str) -> laravel::Result<Vec<News>> {
    let body = json!({ "scheduled_change": null });

    told(&ask(Method::PATCH, &format!("/subscriptions/{id}"), &body).await?).await
}

/// The page of Paddle with receipts and the card.
pub async fn portal(id: &str, customer: &str) -> laravel::Result<String> {
    let body = json!({ "subscription_ids": [id] });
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
