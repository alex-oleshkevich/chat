use aws_lc_rs::signature::{RSA_PKCS1_2048_8192_SHA256, UnparsedPublicKey};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use laravel::http::client;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::{crypt, db, lang};
use serde_json::{Value, json};

use super::{Checkout, Gateway, Mode, News, Paid, Returned, State, Subscribed, Words, ledger, refused};
use crate::actions::plans::{GRACE_MS, Plan};
use crate::config::bepaid::Bepaid;
use crate::models::User;
use crate::support::clock::{DAY_MS, now_ms};

const API: &str = "https://api.bepaid.by";

pub const WORDS: Words = Words {
    seller: "bePaid for :company, the seller",
    terms: "The seller is :company, payments are taken by bePaid, and the price includes taxes.",
    work: "takes the payment",
};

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

async fn vat_permille() -> laravel::Result<i64> {
    Ok(db::query!("SELECT vat_permille FROM platform")
        .scalar()
        .await?
        .unwrap_or(0))
}

const fn dollars(amount: i64, rate_permille: i64) -> i64 {
    amount * 1000 / if rate_permille > 0 { rate_permille } else { 1 }
}

fn moment(value: &Value) -> Option<i64> {
    Some(value.as_str()?.parse::<Timestamp>().ok()?.as_millisecond())
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// What a subscription was made for. It travels sealed, because bePaid also sells a plan by a link that anybody can open.
struct Mark {
    user_id: i64,
    plan_id: i64,
    amount: i64,
    test: bool,
}

/// bePaid keeps 255 characters, and the sealed text fits while it is shorter than 32.
pub fn mark(user_id: i64, plan_id: i64, amount: i64) -> laravel::Result<String> {
    let test = u8::from(Bepaid::current().test);

    crypt::encrypt_string(&format!("{user_id}-{plan_id}-{amount}-{test}"))
}

fn read_mark(letter: &Value) -> Option<Mark> {
    let text = crypt::decrypt_string(letter["tracking_id"].as_str()?).ok()?;
    let parts: Vec<i64> = text.split('-').map(str::parse).collect::<Result<_, _>>().ok()?;
    let [user_id, plan_id, amount, test] = parts[..] else {
        return None;
    };
    let sold = &letter["plan"];
    let same_price = sold["plan"]["amount"].as_i64().is_none_or(|paid| paid == amount)
        && sold["currency"]
            .as_str()
            .is_none_or(|paid| paid == Gateway::Bepaid.currency());
    if !same_price {
        tracing::error!(id = %letter["id"], "a subscription of bePaid has another price than the plan it names");
        return None;
    }

    Some(Mark {
        user_id,
        plan_id,
        amount,
        test: test == 1,
    })
}

pub async fn read(letter: &Value) -> laravel::Result<Vec<News>> {
    let transaction = &letter["transaction"];
    // Not every letter names the mode.
    let test = letter["plan"]["test"]
        .as_bool()
        .or(transaction["test"].as_bool())
        .or_else(|| Some(read_mark(letter)?.test));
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
        "failed" | "error" => (State::GaveUp, false),
        // The steps on the way to a payment.
        _ => return Ok(Vec::new()),
    };
    let paid = last["status"] == "successful";
    let settled = state == State::Active && !ends && paid;
    let period = moment(&letter["active_to"])
        .or_else(|| moment(&letter["renew_at"]))
        .filter(|_| state == State::Active && (paid || !ends))
        .and_then(|end| Some((paid_at.or_else(|| ledger::month_before(end))?, end)));
    let occurred_at = if ends { moment(&letter["cancelled_at"]) } else { paid_at };
    // The page is opened before the payment, and two of them may be paid in another order. The first letter we get may
    // also be about a renewal, but a page does not wait for a payment longer than a day.
    let opened_at = moment(&letter["created_at"]);
    let bought_at = match (paid_at, opened_at) {
        (Some(paid), Some(opened)) => Some(paid.min(opened + DAY_MS)),
        (paid, opened) => paid.or(opened),
    };
    let mark = read_mark(letter);
    let (user_id, plan_id) = mark.as_ref().map(|mark| (mark.user_id, mark.plan_id)).unzip();
    let mut news = vec![News::Subscribed(Subscribed {
        id: text(&letter["id"]),
        customer: letter["customer"]["id"].as_str().map(str::to_owned),
        user_id,
        plan_id,
        state,
        period,
        ends,
        settled,
        bought_at,
        occurred_at: occurred_at.unwrap_or_else(now_ms),
    })];

    if settled {
        // The letters name no fee, so it is counted by the contract the admin wrote down. The seller pays the VAT, which
        // is inside the price.
        let (terms, vat) = (Gateway::Bepaid.terms().await?, vat_permille().await?);
        let amount = letter["plan"]["plan"]["amount"]
            .as_i64()
            .or(mark.map(|mark| mark.amount));
        let total = dollars(amount.unwrap_or(0), terms.rate_permille);
        news.push(News::Paid(Paid {
            id: text(&last["uid"]),
            subscription: Some(text(&letter["id"])),
            user_id,
            plan_id,
            total_cents: total,
            tax_cents: total * vat / (1000 + vat),
            fee_cents: total * terms.fee_permille / 1000,
            rate_permille: terms.rate_permille,
            at: paid_at.unwrap_or_else(now_ms),
        }));
    }

    Ok(news)
}

/// The money goes back at the rate it came with, and the fee stays with bePaid.
async fn returned(transaction: &Value) -> laravel::Result<Vec<News>> {
    let went_back = matches!(transaction["type"].as_str(), Some("refund" | "chargeback"));
    if !went_back || transaction["status"] != "successful" {
        return Ok(Vec::new());
    }
    let payment = text(&transaction["parent_uid"]);
    let known = ledger::known_payment(&payment).await?;
    let total = dollars(transaction["amount"].as_i64().unwrap_or(0), known.rate_permille);

    Ok(vec![News::Returned(Returned {
        id: text(&transaction["uid"]),
        payment,
        total_cents: -total,
        tax_cents: -(total * known.tax_cents / known.total_cents.max(1)),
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

pub(super) async fn checkout(user: &User, plan: &Plan, ip: &str) -> laravel::Result<Checkout> {
    let site = laravel::config().app.url.trim_end_matches('/').to_owned();
    let language = lang::locale();
    let body = json!({
        "tracking_id": mark(user.id, plan.id, plan.price_cents)?,
        "notification_url": format!("{site}/webhooks/bepaid"),
        "return_url": format!("{site}/plan/done?plan={}", plan.id),
        "customer": { "email": user.email, "ip": ip },
        "settings": { "language": language },
        "plan": {
            "title": plan.name,
            "currency": Gateway::Bepaid.currency(),
            "language": language,
            "test": Bepaid::current().test,
            "infinite": true,
            // One a day after a refusal, so that it goes on for as long as the plan works unpaid.
            "number_payment_attempts": GRACE_MS / DAY_MS + 1,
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

    subscribed(&answer).await
}
