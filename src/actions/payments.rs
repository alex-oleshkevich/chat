//! Taking money for plans. A gateway only asks its service and translates the letters of it into `News`; what they
//! mean for a plan is decided once for all of them in `ledger`.

pub mod bepaid;
mod ledger;
pub mod paddle;

use std::fmt;
use std::str::FromStr;

use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;
use serde_json::Value;

use crate::actions::plans::{self, Plan, Subscription};
use crate::config::payments::Payments;
use crate::models::User;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Gateway {
    Paddle,
    Bepaid,
}

impl FromStr for Gateway {
    type Err = String;

    fn from_str(name: &str) -> Result<Self, Self::Err> {
        match name {
            "paddle" => Ok(Self::Paddle),
            "bepaid" => Ok(Self::Bepaid),
            _ => Err(format!("`{name}` takes no payments here, choose paddle or bepaid")),
        }
    }
}

impl fmt::Display for Gateway {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.id())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Off,
    Test,
    Live,
}

/// What a person may do with a subscription without buying a new one.
#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct Abilities {
    pub change: bool,
    pub resume: bool,
    /// The service has a page with the card and the receipts.
    pub portal: bool,
}

/// What of a price does not reach us, and how much of the currency a dollar costs.
#[derive(Clone, Copy, Debug)]
pub struct Terms {
    pub rate_permille: i64,
    pub fee_permille: i64,
    pub fee_cents: i64,
}

/// How the browser goes on to pay.
#[derive(Serialize)]
#[serde(tag = "way", rename_all = "lowercase")]
pub enum Checkout {
    /// The window of Paddle over our page.
    Window {
        token: String,
        price: String,
        buyer: String,
        email: String,
    },
    /// A page of the service, which leads back to us.
    Page { url: String },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Active,
    PastDue,
    Ended,
}

/// What a letter or an answer of a service says.
#[derive(Debug)]
pub enum News {
    Subscribed(Subscribed),
    Paid(Paid),
    Returned(Returned),
}

#[derive(Debug)]
pub struct Subscribed {
    pub id: String,
    pub customer: Option<String>,
    pub user_id: Option<i64>,
    pub plan_id: Option<i64>,
    pub state: State,
    /// Nothing when the service does not name it: then the known period goes on.
    pub period: Option<(i64, i64)>,
    pub ends: bool,
    pub occurred_at: i64,
}

/// Sums are in cents of a dollar.
#[derive(Debug)]
pub struct Paid {
    pub id: String,
    pub subscription: Option<String>,
    pub user_id: Option<i64>,
    pub plan_id: Option<i64>,
    pub total_cents: i64,
    pub tax_cents: i64,
    pub fee_cents: i64,
    pub at: i64,
}

/// Money that went back to a person is below zero, and above it when we won a dispute.
#[derive(Debug)]
pub struct Returned {
    pub id: String,
    pub payment: String,
    pub total_cents: i64,
    pub tax_cents: i64,
    pub fee_cents: i64,
    pub at: i64,
}

impl Gateway {
    /// The one that sells plans in this installation. Subscriptions bought through another one stay with it.
    pub fn current() -> Self {
        laravel::config().section::<Payments>().gateway
    }

    /// As it stands in `subscriptions.source`.
    pub const fn id(self) -> &'static str {
        match self {
            Self::Paddle => "paddle",
            Self::Bepaid => "bepaid",
        }
    }

    pub const fn name(self) -> &'static str {
        match self {
            Self::Paddle => "Paddle",
            Self::Bepaid => "bePaid",
        }
    }

    /// The currency of the prices of plans.
    pub const fn currency(self) -> &'static str {
        match self {
            Self::Paddle => "USD",
            Self::Bepaid => "BYN",
        }
    }

    pub const fn abilities(self) -> Abilities {
        let all = matches!(self, Self::Paddle);

        Abilities {
            change: all,
            resume: all,
            portal: all,
        }
    }

    pub fn mode(self) -> Mode {
        match self {
            Self::Paddle => paddle::mode(),
            Self::Bepaid => bepaid::mode(),
        }
    }

    pub async fn terms(self) -> laravel::Result<Terms> {
        match self {
            Self::Paddle => Ok(paddle::TERMS),
            Self::Bepaid => bepaid::terms().await,
        }
    }

    /// Whether this plan can be bought through it.
    pub fn sells(self, plan: &Plan) -> bool {
        !plan.hidden
            && match self {
                Self::Paddle => plan.paddle_price.is_some(),
                Self::Bepaid => true,
            }
    }
}

/// Prices are in the currency of the gateway, so without a rate nobody knows what they are worth.
pub async fn are_open() -> laravel::Result<bool> {
    let gateway = Gateway::current();

    Ok(gateway.mode() != Mode::Off && gateway.terms().await?.rate_permille > 0)
}

pub async fn checkout(user: &User, plan: &Plan, ip: &str) -> laravel::Result<Checkout> {
    let gateway = Gateway::current();
    laravel::abort_unless(gateway.sells(plan) && are_open().await?, 404)?;
    let paid = plans::standing(user.id)
        .await?
        .subscription
        .and_then(|subscription| subscription.gateway());
    laravel::abort_if(paid.is_some_and(|paid| paid.abilities().change), 409)?;

    match gateway {
        Gateway::Paddle => paddle::checkout(user, plan),
        Gateway::Bepaid => bepaid::checkout(user, plan, ip).await,
    }
}

/// Takes a letter whose signature is already checked.
pub async fn hear(gateway: Gateway, letter: &Value) -> laravel::Result<()> {
    let news = match gateway {
        Gateway::Paddle => paddle::read(letter).await?,
        Gateway::Bepaid => bepaid::read(letter).await?,
    };

    ledger::take(gateway, news).await
}

fn gateway_of(subscription: &Subscription) -> laravel::Result<(Gateway, &str)> {
    subscription
        .gateway()
        .zip(subscription.outer_id.as_deref())
        .or_abort(404)
}

pub async fn change(subscription: &Subscription, plan: &Plan) -> laravel::Result<()> {
    laravel::abort_if(plan.hidden, 404)?;
    let (gateway, id) = gateway_of(subscription)?;
    let news = match gateway {
        Gateway::Paddle => paddle::change(id, &plans::find(subscription.plan_id).await?, plan).await?,
        Gateway::Bepaid => laravel::abort!(409),
    };

    ledger::take(gateway, news).await
}

async fn cancel(gateway: Gateway, id: &str) -> laravel::Result<Vec<News>> {
    match gateway {
        Gateway::Paddle => paddle::cancel(id).await,
        Gateway::Bepaid => bepaid::cancel(id).await,
    }
}

pub async fn end(subscription: &Subscription) -> laravel::Result<()> {
    let (gateway, id) = gateway_of(subscription)?;

    ledger::take(gateway, cancel(gateway, id).await?).await
}

pub async fn go_on(subscription: &Subscription) -> laravel::Result<()> {
    let (gateway, id) = gateway_of(subscription)?;
    let news = match gateway {
        Gateway::Paddle => paddle::go_on(id).await?,
        Gateway::Bepaid => laravel::abort!(409),
    };

    ledger::take(gateway, news).await
}

pub async fn portal(subscription: &Subscription) -> laravel::Result<String> {
    let (gateway, id) = gateway_of(subscription)?;
    match gateway {
        Gateway::Paddle => paddle::portal(id, subscription.outer_customer.as_deref().or_abort(404)?).await,
        Gateway::Bepaid => laravel::abort!(404),
    }
}

/// Ends the subscriptions of people who left, until the service confirms.
pub async fn end_abandoned() -> laravel::Result<()> {
    let left: Vec<Subscription> = db::query!(
        "SELECT * FROM subscriptions WHERE cancel_asked = 1 AND source <> 'gift' AND state <> 'ended' AND ends = 0"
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

/// bePaid is silent when the paid time of a cancelled subscription is over.
pub async fn close_finished() -> laravel::Result<()> {
    ledger::close_finished(Gateway::Bepaid).await
}

fn refused(error: &laravel::Error, gateway: Gateway, path: &str) -> laravel::Error {
    tracing::error!(%error, %gateway, path, "a payment service refused a request");

    laravel::abort_with(
        502,
        lang::get!("The payment service did not accept this. Try again in a minute."),
    )
}
