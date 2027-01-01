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

use self::ledger::Former;
use crate::actions::plans::{self, Plan, Subscription};
use crate::config::payments::Payments;
use crate::models::User;
use crate::support::clock::now_ms;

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
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Abilities {
    pub change: bool,
    pub resume: bool,
    /// The service has a page with the card and the receipts.
    pub portal: bool,
}

/// What of a price does not reach us, and how much of the currency a dollar costs.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Terms {
    pub rate_permille: i64,
    pub fee_permille: i64,
    pub fee_cents: i64,
}

/// What the legal pages say of a gateway. `:company` is filled in there.
pub struct Words {
    pub seller: &'static str,
    pub terms: &'static str,
    pub work: &'static str,
}

/// The sites a page may load the checkout from.
#[derive(Default)]
pub struct Sites {
    pub styles: &'static str,
    pub scripts: &'static str,
    pub frames: &'static str,
}

/// What the admin area needs to know to show and count the prices.
#[derive(Serialize)]
pub struct Seller {
    name: &'static str,
    currency: &'static str,
    mode: Mode,
    /// Nothing when the admin writes them.
    terms: Option<Terms>,
    lists_prices: bool,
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
    /// The service does not ask for the money any more, though the plan still works for the grace time.
    GaveUp,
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
    /// The letter itself tells that this period is paid for.
    pub settled: bool,
    /// Puts two subscriptions of one person in order. `occurred_at` puts only the letters about one of them.
    pub bought_at: Option<i64>,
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
    pub rate_permille: i64,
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
        match self {
            Self::Paddle => Abilities {
                change: true,
                resume: true,
                portal: true,
            },
            Self::Bepaid => Abilities {
                change: false,
                resume: false,
                portal: false,
            },
        }
    }

    pub fn mode(self) -> Mode {
        match self {
            Self::Paddle => paddle::mode(),
            Self::Bepaid => bepaid::mode(),
        }
    }

    /// The terms that are the same for everybody. A service with a contract of its own has none.
    pub const fn fixed_terms(self) -> Option<Terms> {
        match self {
            Self::Paddle => Some(paddle::TERMS),
            Self::Bepaid => None,
        }
    }

    pub async fn terms(self) -> laravel::Result<Terms> {
        if let Some(terms) = self.fixed_terms() {
            return Ok(terms);
        }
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

    pub const fn words(self) -> Words {
        match self {
            Self::Paddle => paddle::WORDS,
            Self::Bepaid => bepaid::WORDS,
        }
    }

    pub fn sites(self) -> Sites {
        match self {
            Self::Paddle => paddle::SITES,
            // It opens a page of its own.
            Self::Bepaid => Sites::default(),
        }
    }

    /// Whether the service keeps a list of prices, and a plan is sold only with its price there.
    pub const fn lists_prices(self) -> bool {
        match self {
            Self::Paddle => true,
            Self::Bepaid => false,
        }
    }

    pub fn seller(self) -> Seller {
        Seller {
            name: self.name(),
            currency: self.currency(),
            mode: self.mode(),
            terms: self.fixed_terms(),
            lists_prices: self.lists_prices(),
        }
    }

    /// Whether this plan can be bought through it.
    pub fn sells(self, plan: &Plan) -> bool {
        !plan.hidden && plan.price_cents > 0 && (!self.lists_prices() || plan.paddle_price.is_some())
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
    laravel::abort_if(plans::standing(user.id).await?.paid().is_some_and(moves), 409)?;

    match gateway {
        Gateway::Paddle => paddle::checkout(user, plan),
        Gateway::Bepaid => bepaid::checkout(user, plan, ip).await,
    }
}

/// Whether this subscription moves to another plan, otherwise the plan is bought anew. The prices on the page are those of
/// the current gateway, so a subscription of another one does not move.
pub fn moves(subscription: &Subscription) -> bool {
    subscription
        .gateway()
        .is_some_and(|gateway| gateway == Gateway::current() && gateway.abilities().change)
}

/// Whether it ends for good, and only a new purchase brings the plan back.
pub fn is_final(subscription: &Subscription) -> bool {
    subscription.ends && abilities(subscription).is_some_and(|can| !can.resume)
}

/// What this person may do with this subscription.
pub fn abilities(subscription: &Subscription) -> Option<Abilities> {
    Some(Abilities {
        change: moves(subscription),
        ..subscription.gateway()?.abilities()
    })
}

/// Whether the prices in the list are what this person pays.
pub fn priced_here(subscription: Option<&Subscription>) -> bool {
    subscription
        .and_then(Subscription::gateway)
        .is_none_or(|gateway| gateway == Gateway::current())
}

async fn take(gateway: Gateway, news: Vec<News>) -> laravel::Result<()> {
    for former in ledger::take(gateway, news).await? {
        cancel_former(&former).await;
    }

    Ok(())
}

/// The new plan works already, so a refusal here only means that the clock asks again.
async fn cancel_former(former: &Former) {
    let cancelled = async {
        let gateway: Option<Gateway> = former.source.parse().ok();
        cancel(gateway.or_abort(500)?, &former.outer_id, true).await?;
        ledger::cancelled(former).await
    };
    if let Err(error) = cancelled.await {
        tracing::error!(%error, outer_id = former.outer_id, "a replaced subscription is still not cancelled");
    }
}

/// Takes a letter whose signature is already checked.
pub async fn hear(gateway: Gateway, letter: &Value) -> laravel::Result<()> {
    let news = match gateway {
        Gateway::Paddle => paddle::read(letter).await?,
        Gateway::Bepaid => bepaid::read(letter).await?,
    };

    take(gateway, news).await
}

fn gateway_of(subscription: &Subscription) -> laravel::Result<(Gateway, &str)> {
    subscription
        .gateway()
        .zip(subscription.outer_id.as_deref())
        .or_abort(404)
}

pub async fn change(subscription: &Subscription, plan: &Plan) -> laravel::Result<()> {
    laravel::abort_unless(moves(subscription), 409)?;
    let (gateway, id) = gateway_of(subscription)?;
    laravel::abort_unless(gateway.sells(plan), 404)?;
    let news = match gateway {
        Gateway::Paddle => paddle::change(id, &plans::find(subscription.plan_id).await?, plan).await?,
        Gateway::Bepaid => laravel::abort!(409),
    };

    take(gateway, news).await
}

/// Nothing is asked for after it. What is paid for works on, unless it ends `at_once`.
async fn cancel(gateway: Gateway, id: &str, at_once: bool) -> laravel::Result<Vec<News>> {
    match gateway {
        Gateway::Paddle => paddle::cancel(id, at_once).await,
        Gateway::Bepaid => bepaid::cancel(id).await,
    }
}

pub async fn end(subscription: &Subscription) -> laravel::Result<()> {
    let (gateway, id) = gateway_of(subscription)?;

    // A lapsed one would be asked for the money until the unpaid period is over.
    let lapsed =
        subscription.state == "past_due" && now_ms() >= subscription.period_end.saturating_add(plans::GRACE_MS);

    take(gateway, cancel(gateway, id, lapsed).await?).await
}

pub async fn go_on(subscription: &Subscription) -> laravel::Result<()> {
    let (gateway, id) = gateway_of(subscription)?;
    let news = match gateway {
        Gateway::Paddle => paddle::go_on(id).await?,
        Gateway::Bepaid => laravel::abort!(409),
    };

    take(gateway, news).await
}

pub async fn portal(subscription: &Subscription) -> laravel::Result<String> {
    let (gateway, id) = gateway_of(subscription)?;
    match gateway {
        Gateway::Paddle => paddle::portal(id, subscription.outer_customer.as_deref().or_abort(404)?).await,
        Gateway::Bepaid => laravel::abort!(404),
    }
}

/// Ends the subscriptions of people who left and those that were replaced, until the service confirms.
pub async fn end_abandoned() -> laravel::Result<()> {
    let left: Vec<Subscription> = db::query!(
        "SELECT * FROM subscriptions WHERE cancel_asked AND source <> 'gift' AND state <> 'ended' AND NOT ends"
    )
    .select_as()
    .await?;
    for subscription in left {
        if let Err(error) = end(&subscription).await {
            tracing::error!(%error, "a subscription of a deleted account is still not cancelled");
        }
    }
    for former in ledger::to_cancel().await? {
        cancel_former(&former).await;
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
