use std::collections::{BTreeSet, HashMap};
use std::sync::LazyLock;

use laravel::prelude::*;
use laravel::{db, lang};
use serde::{Deserialize, Serialize};

use crate::actions::connections::host_of;
use crate::actions::connectors;
use crate::models::User;

/// What we offer to connect, before the admin has changed anything.
pub static CATALOG: LazyLock<Vec<Offer>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../resources/connectors.json")).expect("the catalog is valid")
});

/// Holds the old names of the zones too, because browsers still send them.
static COUNTRY_OF_ZONE: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../resources/timezones.json")).expect("the time zones are valid")
});

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Offer {
    pub name: String,
    pub url: String,
    pub icon: String,
    pub about: String,
    pub group: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    /// The service lets in only the apps registered with it by hand.
    #[serde(default, skip_serializing)]
    invited: bool,
    #[serde(default = "yes")]
    pub on: bool,
    /// Empty means everywhere.
    #[serde(default)]
    pub countries: Vec<String>,
}

fn yes() -> bool {
    true
}

#[derive(db::FromRow)]
struct Choice {
    url: String,
    is_on: bool,
    #[db(json)]
    countries: Vec<String>,
}

pub fn lists(url: &str) -> bool {
    let parsed = url::Url::parse(url).ok();

    CATALOG
        .iter()
        .any(|offer| parsed.is_some() && url::Url::parse(&offer.url).ok() == parsed)
}

pub async fn all() -> laravel::Result<Vec<Offer>> {
    let known = connectors::known_hosts().await?;
    let choices: Vec<Choice> = db::query!("SELECT url, is_on, countries FROM offers")
        .select_as()
        .await?;
    let mut choices: HashMap<String, Choice> = choices.into_iter().map(|choice| (choice.url.clone(), choice)).collect();

    Ok(CATALOG
        .iter()
        .cloned()
        .map(|mut offer| {
            if let Some(choice) = choices.remove(&offer.url) {
                offer.on = choice.is_on;
                offer.countries = choice.countries;
            }
            offer.on &= !offer.invited || known.contains(&host_of(&offer.url));

            offer
        })
        .collect())
}

pub async fn open_to(user: &User) -> laravel::Result<Vec<Offer>> {
    let country = user.timezone.as_ref().and_then(|zone| COUNTRY_OF_ZONE.get(zone));
    let mut offers = all().await?;
    offers.retain(|offer| {
        offer.on && (offer.countries.is_empty() || country.is_some_and(|country| offer.countries.contains(country)))
    });

    Ok(offers)
}

pub fn countries() -> BTreeSet<&'static str> {
    COUNTRY_OF_ZONE.values().map(String::as_str).collect()
}

pub async fn choose(url: &str, on: bool, chosen: &[String]) -> laravel::Result<()> {
    let offer = CATALOG.iter().find(|offer| offer.url == url).or_abort(404)?;
    let known = countries();
    laravel::abort_unless(chosen.iter().all(|country| known.contains(country.as_str())), 422)?;
    if on && offer.invited && !connectors::known_hosts().await?.contains(&host_of(url)) {
        laravel::abort!(
            422,
            "{}",
            lang::get!(
                ":name lets in only registered apps. Add it to the service logins first.",
                name = offer.name
            )
        );
    }

    let countries = serde_json::to_string(&chosen.iter().collect::<BTreeSet<_>>())?;
    db::query!(
        "INSERT INTO offers (url, is_on, countries) VALUES ({url}, {on}, {countries})
         ON CONFLICT (url) DO UPDATE SET is_on = excluded.is_on, countries = excluded.countries"
    )
    .insert()
    .await?;

    Ok(())
}
