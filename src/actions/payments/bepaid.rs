use aws_lc_rs::signature::{RSA_PKCS1_2048_8192_SHA256, UnparsedPublicKey};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use laravel::http::client;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{db, lang};
use serde_json::{Value, json};

use super::{Checkout, Gateway, Mode, News, Paid, Returned, State, Subscribed, Terms, ledger, refused};
use crate::actions::plans::Plan;
use crate::config::bepaid::Bepaid;
use crate::models::User;
use crate::support::clock::now_ms;

const API: &str = "https://api.bepaid.by";

pub fn is_signed(public_key: &str, signature: &str, body: &[u8]) -> bool {
    let decode = |text: &str| STANDARD.decode(text.split_whitespace().collect::<String>()).ok();
    let (Some(key), Some(signature)) = (decode(public_key), decode(signature)) else {
        return false;
    };

    UnparsedPublicKey::new(&RSA_PKCS1_2048_8192_SHA256, key)
        .verify(body, &signature)
        .is_ok()
}

pub fn mode() -> Mode {
    let bepaid = Bepaid::current();

    match (bepaid.is_connected(), bepaid.test) {
        (false, _) => Mode::Off,
        (_, true) => Mode::Test,
        (_, false) => Mode::Live,
    }
}

/// The letters name no fee, so it is counted by the contract the admin wrote down.
pub async fn terms() -> laravel::Result<Terms> {
    let row = db::query!("SELECT rate_permille, card_fee_permille FROM platform")
        .select_one()
        .await?
        .or_abort(500)?;

    Ok(Terms {
        rate_permille: row.try_get("rate_permille")?,
        fee_permille: row.try_get("card_fee_permille")?,
        fee_cents: 0,
    })
}

struct Sum {
    total: i64,
    tax: i64,
    fee: i64,
}

/// What a sum of bePaid is in cents of a dollar. The seller pays the VAT, which is inside the price.
async fn dollars(amount: i64) -> laravel::Result<Sum> {
    let terms = terms().await?;
    let vat = db::query!("SELECT vat_permille FROM platform")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);
    let total = amount * 1000 / terms.rate_permille.max(1);

    Ok(Sum {
        total,
        tax: total * vat / (1000 + vat),
        fee: total * terms.fee_permille / 1000,
    })
}

fn moment(value: &Value) -> Option<i64> {
    Some(value.as_str()?.parse::<Timestamp>().ok()?.as_millisecond())
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// We make every subscription ourselves, so its mark names the account and the plan.
fn read_mark(letter: &Value) -> Option<(i64, i64)> {
    let mut parts = letter["tracking_id"].as_str()?.split('-');

    Some((parts.next()?.parse().ok()?, parts.next()?.parse().ok()?))
}

pub async fn read(letter: &Value) -> laravel::Result<Vec<News>> {
    let transaction = &letter["transaction"];
    let test = letter["plan"]["test"].as_bool().or(transaction["test"].as_bool());
    if test.is_some_and(|test| test != Bepaid::current().test) {
        tracing::warn!("a letter of bePaid came from the other mode, test or live");
        return Ok(Vec::new());
    }

    if transaction.is_object() {
        returned(transaction).await
    } else {
        subscribed(letter).await
    }
}

async fn subscribed(letter: &Value) -> laravel::Result<Vec<News>> {
    let last = &letter["last_transaction"];
    let paid_at = moment(&last["created_at"]);
    let (state, ends) = match letter["state"].as_str().unwrap_or_default() {
        "active" => (State::Active, false),
        "failed_attempt" | "rescuing" => (State::PastDue, false),
        // It is not renewed any more, but the paid time is left.
        "canceled" => (State::Active, true),
        "failed" | "error" => (State::Ended, false),
        // The steps on the way to a payment.
        _ => return Ok(Vec::new()),
    };
    let renewed = state == State::Active && !ends;
    let period = moment(&letter["active_to"])
        .or_else(|| moment(&letter["renew_at"]))
        .filter(|_| renewed)
        .and_then(|end| Some((paid_at.or_else(|| ledger::month_before(end))?, end)));
    let occurred_at = if ends { moment(&letter["cancelled_at"]) } else { paid_at };
    let (user_id, plan_id) = read_mark(letter).unzip();
    let mut news = vec![News::Subscribed(Subscribed {
        id: text(&letter["id"]),
        customer: letter["customer"]["id"].as_str().map(str::to_owned),
        user_id,
        plan_id,
        state,
        period,
        ends,
        occurred_at: occurred_at.unwrap_or_else(now_ms),
    })];

    if renewed && last["status"] == "successful" {
        let sum = dollars(letter["plan"]["plan"]["amount"].as_i64().unwrap_or(0)).await?;
        news.push(News::Paid(Paid {
            id: text(&last["uid"]),
            subscription: Some(text(&letter["id"])),
            user_id,
            plan_id,
            total_cents: sum.total,
            tax_cents: sum.tax,
            fee_cents: sum.fee,
            at: paid_at.unwrap_or_else(now_ms),
        }));
    }

    Ok(news)
}

/// The fee of the payment is not given back.
async fn returned(transaction: &Value) -> laravel::Result<Vec<News>> {
    let went_back = matches!(transaction["type"].as_str(), Some("refund" | "chargeback"));
    if !went_back || transaction["status"] != "successful" {
        return Ok(Vec::new());
    }
    let sum = dollars(transaction["amount"].as_i64().unwrap_or(0)).await?;

    Ok(vec![News::Returned(Returned {
        id: text(&transaction["uid"]),
        payment: text(&transaction["parent_uid"]),
        total_cents: -sum.total,
        tax_cents: -sum.tax,
        fee_cents: 0,
        at: moment(&transaction["created_at"]).unwrap_or_else(now_ms),
    })])
}

async fn send(request: client::PendingRequest) -> laravel::Result<Value> {
    let bepaid = Bepaid::current();

    Ok(request
        .basic_auth(&bepaid.shop_id, &bepaid.secret_key)
        .ensure_successful()
        .await?
        .json()?)
}

pub async fn checkout(user: &User, plan: &Plan, ip: &str) -> laravel::Result<Checkout> {
    let site = laravel::config().app.url.trim_end_matches('/').to_owned();
    let language = lang::locale();
    let body = json!({
        "tracking_id": format!("{}-{}-{}", user.id, plan.id, laravel::str::random(16)),
        "notification_url": format!("{site}/webhooks/bepaid"),
        "return_url": format!("{site}/plan/done"),
        "customer": { "email": user.email, "ip": ip },
        "settings": { "language": language },
        "plan": {
            "title": plan.name,
            "currency": Gateway::Bepaid.currency(),
            "language": language,
            "test": Bepaid::current().test,
            "infinite": true,
            "plan": { "amount": plan.price_cents, "interval": 1, "interval_unit": "month" },
        },
    });
    let answer = send(client::post(format!("{API}/subscriptions")).json(&body))
        .await
        .map_err(|error| refused(&error, Gateway::Bepaid, "/subscriptions"))?;

    Ok(Checkout::Page {
        url: answer["redirect_url"].as_str().or_abort(502)?.to_owned(),
    })
}

/// A subscription that is already cancelled cannot be cancelled again, and that is no error for us.
pub async fn cancel(id: &str) -> laravel::Result<Vec<News>> {
    let path = format!("/subscriptions/{id}/cancel");
    let body = json!({ "cancel_reason": "Customer's request" });
    let answer = match send(client::post(format!("{API}{path}")).json(&body)).await {
        Ok(answer) => answer,
        Err(error) => match send(client::get(format!("{API}/subscriptions/{id}"))).await {
            Ok(now) if matches!(now["state"].as_str(), Some("canceled" | "failed" | "error")) => now,
            _ => return Err(refused(&error, Gateway::Bepaid, &path)),
        },
    };

    read(&answer).await
}
