use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use laravel::ai::{Tool, ToolContext, ToolOutput};
use laravel::http::client;
use laravel::prelude::*;
use laravel::{cache, db, lang};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use url::Url;

use crate::actions::answers::ChatAgent;
use crate::actions::files::{self, FileKind};
use crate::actions::tools::Desk;

pub const TOOL: &str = "show_card";
const MOST_CHARS: usize = 24_000;
const MOST_ITEMS: usize = 60;
const BRIEF_CHARS: usize = 1_500;
const AGENT: &str = "Mozilla/5.0 (compatible; ChatReader/1.0)";

pub const ABOUT: &str = "Show a ready card with controls when the answer is one of the things below. The person sees and uses it at once. \
     Write one or two sentences first, then call this, and do not repeat in words what is on the card. One card is usually enough. \
     All words are in the person's language. Give data as JSON with these fields, ? marks what may be left out.\n\
     These bring fresh data by themselves, so do not search for it:\n\
     weather {place, latitude, longitude, timezone: Europe/Warsaw}\n\
     rates {base: EUR, quote: PLN, amount?} any two currencies\n\
     crypto {coin: BTC, currency: USD or EUR}\n\
     video {url, chapters?: [{at: seconds, title}]} a YouTube video whose address you got from a page or the person\n\
     Everyday:\n\
     recipe {title, portions, minutes, ingredients: [{name, amount?: number, unit?}], steps: [{text, minutes?}], note?}\n\
     timer {title, phases: [{name, seconds}], repeat}\n\
     checklist {title, groups: [{name?, items: [text]}]}\n\
     countdown {title, date: 2027-01-31T18:00, note?}\n\
     event {title, start: 2027-01-31T18:00, end, place?, note?}\n\
     nutrition {title, portions, calories, protein, fat, carbs, items?: [{name, calories}]} for one portion, in grams\n\
     workout {title, exercises: [{name, sets, reps: text, weight?: text, rest: seconds}]}\n\
     Money:\n\
     loan {title, currency, amount, rate: percent a year, years}\n\
     split {title, currency, total, people, tip: percent}\n\
     units {quantity: length|weight|volume|temperature|speed|area|data, from, to, amount} with units like km, mi, kg, lb, l, cup, c, f, kmh, m2, gb\n\
     Travel:\n\
     trip {title, days: [{title, date?: 2027-01-31, stops: [{time?, name, note?, address?}]}]}\n\
     places {title, places: [{name, kind, address, rating?, price?: 1 to 4, hours?, note?, link?}]}\n\
     flights {title, currency, flights: [{airline, number, from, to, departs: 2027-01-31T18:00, arrives, minutes, stops, price?, link?}]} with codes of airports and local times\n\
     clock {title, cities: [{name, timezone}]} to compare time or find an hour for a call\n\
     Data:\n\
     chart {title, look: line|area|bar|donut, labels: [text], series: [{name, values: [number]}], unit?, note?}\n\
     numbers {title, items: [{label, value: text, change?: percent, less_is_better?, trend?: [number]}]}\n\
     products {title, currency, items: [{name, price, rating?, best?, pluses: [text], minuses: [text], specs: [{name, value}], link?}]}\n\
     decision {title, options: [text], criteria: [{name, weight: 1 to 5, scores: [0 to 10 for every option]}]}\n\
     timeline {title, events: [{when, title, text}]}\n\
     game {competition, status, home, away, home_score, away_score, events?: [{minute, side: home|away, text}], stats?: [{name, home, away}]}\n\
     Learning and work:\n\
     quiz {title, questions: [{question, options: [text], right: index from 0, why}]}\n\
     flashcards {title, cards: [{front, back}]}\n\
     word {word, language: en-US, sound?, kind, meanings: [{meaning, example, translation}]}\n\
     guide {title, steps: [{title, text}]} work done with hands, one step at a time\n\
     palette {title, colors: [{name, hex}]}\n\
     letter {title, to?, versions: [{name, subject?, text}]} words to send, in one to three tones\n\
     before_after {title, before, after} two pictures from this chat by their ids\n\
     Places, flights, products, prices, games and other facts of today must come from pages you have read, never from memory.";

/// Cards of one answer on their way from the tool to the steps. The model gets only a few words about them.
#[derive(Default)]
pub struct Drawn(Mutex<HashMap<String, Value>>);

impl Drawn {
    fn keep(&self, call_id: String, card: Value) {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(call_id, card);
    }

    pub fn take(&self, call_id: &str) -> Option<Value> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).remove(call_id)
    }
}

/// A list a card can show: not empty and not endless.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(try_from = "Vec<T>")]
pub struct Few<T>(Vec<T>);

impl<T> TryFrom<Vec<T>> for Few<T> {
    type Error = String;

    fn try_from(items: Vec<T>) -> Result<Self, String> {
        if items.is_empty() || items.len() > MOST_ITEMS {
            return Err(format!("a list must have 1 to {MOST_ITEMS} items"));
        }

        Ok(Self(items))
    }
}

/// An address a person may open.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Address(String);

impl TryFrom<String> for Address {
    type Error = String;

    fn try_from(address: String) -> Result<Self, String> {
        match Url::parse(&address) {
            Ok(url) if matches!(url.scheme(), "http" | "https") => Ok(Self(url.into())),
            _ => Err(format!("{address:?} is not a full address of a page")),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "card", rename_all = "snake_case")]
pub enum Card {
    Weather {
        place: String,
        latitude: f64,
        longitude: f64,
        timezone: String,
        #[serde(default)]
        forecast: Vec<Hour>,
    },
    Rates {
        base: String,
        quote: String,
        #[serde(default = "one")]
        amount: f64,
        #[serde(default)]
        history: Vec<Rate>,
    },
    Crypto {
        coin: String,
        currency: String,
        #[serde(default)]
        history: Vec<Rate>,
    },
    Video {
        url: Address,
        #[serde(default)]
        chapters: Vec<Chapter>,
        #[serde(default)]
        id: String,
        #[serde(default)]
        title: String,
        #[serde(default)]
        author: String,
    },
    Recipe {
        title: String,
        portions: f64,
        minutes: f64,
        ingredients: Few<Ingredient>,
        steps: Few<RecipeStep>,
        note: Option<String>,
    },
    Timer {
        title: String,
        phases: Few<Phase>,
        #[serde(default = "one")]
        repeat: f64,
    },
    Checklist {
        title: String,
        groups: Few<Group>,
    },
    Countdown {
        title: String,
        date: String,
        note: Option<String>,
    },
    Event {
        title: String,
        start: String,
        end: String,
        place: Option<String>,
        note: Option<String>,
    },
    Nutrition {
        title: String,
        #[serde(default = "one")]
        portions: f64,
        calories: f64,
        protein: f64,
        fat: f64,
        carbs: f64,
        #[serde(default)]
        items: Vec<Dish>,
    },
    Workout {
        title: String,
        exercises: Few<Exercise>,
    },
    Loan {
        title: String,
        currency: String,
        amount: f64,
        rate: f64,
        years: f64,
    },
    Split {
        title: String,
        currency: String,
        total: f64,
        people: f64,
        #[serde(default)]
        tip: f64,
    },
    Units {
        quantity: Quantity,
        from: String,
        to: String,
        amount: f64,
    },
    Trip {
        title: String,
        days: Few<Day>,
    },
    Places {
        title: String,
        places: Few<Place>,
    },
    Flights {
        title: String,
        currency: String,
        flights: Few<Flight>,
    },
    Clock {
        title: String,
        cities: Few<City>,
    },
    Chart {
        title: String,
        look: Look,
        labels: Few<String>,
        series: Few<Series>,
        unit: Option<String>,
        note: Option<String>,
    },
    Numbers {
        title: String,
        items: Few<Number>,
    },
    Products {
        title: String,
        currency: String,
        items: Few<Product>,
    },
    Decision {
        title: String,
        options: Few<String>,
        criteria: Few<Criterion>,
    },
    Timeline {
        title: String,
        events: Few<Moment>,
    },
    Game {
        competition: String,
        status: String,
        home: String,
        away: String,
        home_score: f64,
        away_score: f64,
        #[serde(default)]
        events: Vec<GameEvent>,
        #[serde(default)]
        stats: Vec<GameStat>,
    },
    Quiz {
        title: String,
        questions: Few<Question>,
    },
    Flashcards {
        title: String,
        cards: Few<Flashcard>,
    },
    Word {
        word: String,
        language: String,
        sound: Option<String>,
        kind: String,
        meanings: Few<Meaning>,
    },
    Guide {
        title: String,
        steps: Few<GuideStep>,
    },
    Palette {
        title: String,
        colors: Few<Color>,
    },
    Letter {
        title: String,
        to: Option<String>,
        versions: Few<Version>,
    },
    BeforeAfter {
        title: String,
        before: String,
        after: String,
    },
}

const fn one() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Hour {
    /// When it begins, in milliseconds.
    pub at: i64,
    pub hours: i64,
    pub degrees: f64,
    pub feels: f64,
    /// The name of the sky at MET Norway, like partlycloudy_day.
    pub sky: String,
    pub rain: f64,
    pub wind: f64,
    pub humidity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rate {
    pub date: String,
    pub rate: f64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Chapter {
    at: f64,
    title: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Ingredient {
    name: String,
    amount: Option<f64>,
    unit: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RecipeStep {
    text: String,
    minutes: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Phase {
    name: String,
    seconds: f64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Group {
    name: Option<String>,
    items: Few<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Dish {
    name: String,
    calories: f64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Exercise {
    name: String,
    sets: f64,
    reps: String,
    weight: Option<String>,
    #[serde(default)]
    rest: f64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Quantity {
    Length,
    Weight,
    Volume,
    Temperature,
    Speed,
    Area,
    Data,
}

impl Quantity {
    /// The same names are in units.ts, where they are counted.
    const fn units(&self) -> &'static [&'static str] {
        match self {
            Self::Length => &["mm", "cm", "m", "km", "in", "ft", "yd", "mi"],
            Self::Weight => &["g", "kg", "t", "oz", "lb"],
            Self::Volume => &["ml", "l", "tsp", "tbsp", "cup", "pt", "gal"],
            Self::Temperature => &["c", "f", "k"],
            Self::Speed => &["ms", "kmh", "mph", "kn"],
            Self::Area => &["m2", "km2", "ha", "ft2", "ac"],
            Self::Data => &["kb", "mb", "gb", "tb"],
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Day {
    title: String,
    date: Option<String>,
    stops: Few<Stop>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Stop {
    time: Option<String>,
    name: String,
    note: Option<String>,
    address: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Place {
    name: String,
    kind: String,
    address: String,
    rating: Option<f64>,
    price: Option<f64>,
    hours: Option<String>,
    note: Option<String>,
    link: Option<Address>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Flight {
    airline: String,
    number: String,
    from: String,
    to: String,
    departs: String,
    arrives: String,
    minutes: f64,
    #[serde(default)]
    stops: f64,
    price: Option<f64>,
    link: Option<Address>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct City {
    name: String,
    timezone: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Look {
    Line,
    Area,
    Bar,
    Donut,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Series {
    name: String,
    values: Few<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Number {
    label: String,
    value: String,
    change: Option<f64>,
    #[serde(default)]
    less_is_better: bool,
    #[serde(default)]
    trend: Vec<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Product {
    name: String,
    price: f64,
    rating: Option<f64>,
    #[serde(default)]
    best: bool,
    #[serde(default)]
    pluses: Vec<String>,
    #[serde(default)]
    minuses: Vec<String>,
    #[serde(default)]
    specs: Vec<Spec>,
    link: Option<Address>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Spec {
    name: String,
    value: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Criterion {
    name: String,
    weight: f64,
    scores: Few<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Moment {
    when: String,
    title: String,
    #[serde(default)]
    text: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Home,
    Away,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GameEvent {
    minute: String,
    side: Side,
    text: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GameStat {
    name: String,
    home: f64,
    away: f64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Question {
    question: String,
    options: Few<String>,
    right: usize,
    #[serde(default)]
    why: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Flashcard {
    front: String,
    back: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Meaning {
    meaning: String,
    #[serde(default)]
    example: String,
    #[serde(default)]
    translation: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GuideStep {
    title: String,
    text: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Color {
    name: String,
    hex: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Version {
    name: String,
    subject: Option<String>,
    text: String,
}

pub fn tool(desk: &Desk) -> Tool<ChatAgent> {
    let schema = json!({
        "type": "object",
        "properties": {
            "card": { "type": "string", "description": "The name of the card, like recipe." },
            "data": { "type": "string", "description": "The fields of the card as a JSON object." }
        },
        "required": ["card", "data"]
    });

    let (user, drawn) = (desk.user.clone(), desk.drawn.clone());

    Tool::dynamic(TOOL, ABOUT, schema, move |ctx: ToolContext, input: Value| {
        let (user, drawn) = (user.clone(), drawn.clone());

        async move {
            let mut card = match read(&input) {
                Ok(card) => card,
                Err(problem) => laravel::abort!(422, "{}", problem),
            };
            if let Card::BeforeAfter { before, after, .. } = &card {
                for uid in [before, after] {
                    let file = files::find(&user, uid).await?;
                    laravel::abort_unless(file.kind == FileKind::Image, 422)?;
                }
            }
            let news = card.bring().await?;
            drawn.keep(ctx.tool_call_id, serde_json::to_value(&card)?);

            Ok(ToolOutput::text(match news {
                Some(news) => format!("The card is on the screen. What it shows: {news}"),
                None => "The card is on the screen.".to_owned(),
            }))
        }
    })
}

/// The card a model asked for, or what is wrong with it in words the model can use to correct itself.
pub fn read(input: &Value) -> Result<Card, String> {
    let mut data = match &input["data"] {
        Value::String(text) if text.len() > MOST_CHARS => return Err("The card is too large.".to_owned()),
        Value::String(text) => serde_json::from_str(text).map_err(|error| format!("data is not JSON: {error}"))?,
        other => other.clone(),
    };
    let fields = data.as_object_mut().ok_or("data must be an object.")?;
    // These are filled here, and a model must not be able to make them up.
    for ours in ["forecast", "history", "id", "author"] {
        fields.remove(ours);
    }
    fields.insert("card".to_owned(), input["card"].clone());
    let card: Card = serde_json::from_value(data).map_err(|error| error.to_string())?;
    check(&card)?;

    Ok(card)
}

fn is_date(text: &str) -> bool {
    text.parse::<laravel::time::civil::DateTime>().is_ok()
}

fn is_zone(name: &str) -> bool {
    laravel::time::Timestamp::UNIX_EPOCH.in_tz(name).is_ok()
}

fn is_code(text: &str) -> bool {
    (2..=6).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

fn is_currency(text: &str) -> bool {
    text.len() == 3 && text.bytes().all(|byte| byte.is_ascii_alphabetic())
}

fn is_color(text: &str) -> bool {
    text.strip_prefix('#')
        .is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

fn check(card: &Card) -> Result<(), String> {
    let must = |good: bool, words: &str| if good { Ok(()) } else { Err(words.to_owned()) };

    match card {
        Card::Weather {
            latitude,
            longitude,
            timezone,
            ..
        } => must(
            latitude.abs() <= 90.0 && longitude.abs() <= 180.0 && is_zone(timezone),
            "Give real coordinates and a time zone like Europe/Warsaw.",
        ),
        Card::Rates { base, quote, .. } => must(
            is_code(base) && is_code(quote) && base != quote,
            "Give two different currency codes like EUR and PLN.",
        ),
        Card::Crypto { coin, currency, .. } => must(is_code(coin) && is_code(currency), "Give codes like BTC and USD."),
        Card::Recipe { portions, .. } | Card::Nutrition { portions, .. } => {
            must(*portions > 0.0, "portions must be more than 0.")
        }
        Card::Timer { phases, repeat, .. } => must(
            phases.0.iter().all(|phase| (1.0..=86_400.0).contains(&phase.seconds)) && (1.0..=99.0).contains(repeat),
            "A phase lasts 1 to 86400 seconds and repeats 1 to 99 times.",
        ),
        Card::Countdown { date, .. } => must(is_date(date), "date must look like 2027-01-31T18:00."),
        Card::Event { start, end, .. } => must(
            is_date(start) && is_date(end),
            "start and end must look like 2027-01-31T18:00.",
        ),
        Card::Workout { exercises, .. } => must(
            exercises.0.iter().all(|exercise| (1.0..=20.0).contains(&exercise.sets)),
            "An exercise has 1 to 20 sets.",
        ),
        Card::Loan {
            currency,
            amount,
            rate,
            years,
            ..
        } => must(
            is_currency(currency) && *amount > 0.0 && (0.0..=100.0).contains(rate) && (0.5..=50.0).contains(years),
            "Give a currency code, an amount above 0, a rate of 0 to 100 and 0.5 to 50 years.",
        ),
        Card::Split {
            currency,
            total,
            people,
            ..
        } => must(
            is_currency(currency) && *total > 0.0 && (1.0..=99.0).contains(people),
            "Give a currency code, a total above 0 and 1 to 99 people.",
        ),
        Card::Units { quantity, from, to, .. } => {
            let units = quantity.units();

            must(
                units.contains(&from.as_str()) && units.contains(&to.as_str()),
                &format!("For this quantity use the units {}.", units.join(", ")),
            )
        }
        Card::Trip { days, .. } => must(
            days.0
                .iter()
                .all(|day| day.date.as_deref().is_none_or(|date| is_date(&format!("{date}T00:00")))),
            "The date of a day must look like 2027-01-31.",
        ),
        Card::Flights { currency, flights, .. } => must(
            is_currency(currency)
                && flights
                    .0
                    .iter()
                    .all(|flight| is_date(&flight.departs) && is_date(&flight.arrives)),
            "Give a currency code, and departs and arrives like 2027-01-31T18:00.",
        ),
        Card::Clock { cities, .. } => must(
            cities.0.iter().all(|city| is_zone(&city.timezone)),
            "Every city needs a time zone like Europe/Warsaw.",
        ),
        Card::Chart {
            look, labels, series, ..
        } => {
            must(
                series.0.iter().all(|line| line.values.0.len() == labels.0.len()),
                "Every series needs as many values as there are labels.",
            )?;
            must(series.0.len() <= 6, "Show at most 6 series.")?;
            must(
                !matches!(look, Look::Donut)
                    || (series.0.len() == 1
                        && labels.0.len() <= 6
                        && series.0[0].values.0.iter().all(|value| *value >= 0.0)),
                "A donut has one series of 2 to 6 parts, none below 0. Use bar for more.",
            )
        }
        Card::Products { currency, .. } => must(is_currency(currency), "Give a currency code like PLN."),
        Card::Decision { options, criteria, .. } => must(
            criteria.0.iter().all(|one| one.scores.0.len() == options.0.len()),
            "Every criterion needs a score for every option.",
        ),
        Card::Quiz { questions, .. } => must(
            questions.0.iter().all(|one| one.right < one.options.0.len()),
            "right is the index of the right option, from 0.",
        ),
        Card::Palette { colors, .. } => must(
            colors.0.iter().all(|color| is_color(&color.hex)),
            "A color must look like #2b59f5.",
        ),
        _ => Ok(()),
    }
}

impl Card {
    /// Brings what the model cannot know. Returns the news it may talk about.
    async fn bring(&mut self) -> laravel::Result<Option<String>> {
        match self {
            Self::Weather {
                latitude,
                longitude,
                timezone,
                forecast,
                ..
            } => {
                *forecast = weather(*latitude, *longitude).await?;

                Ok(Some(days_of(forecast, timezone)))
            }
            Self::Rates {
                base, quote, history, ..
            } => {
                (*base, *quote) = (base.to_uppercase(), quote.to_uppercase());
                *history = rates(base, quote).await?;

                Ok(course(history, base, quote))
            }
            Self::Crypto {
                coin,
                currency,
                history,
            } => {
                (*coin, *currency) = (coin.to_uppercase(), currency.to_uppercase());
                *history = coin_prices(coin, currency).await?;

                Ok(course(history, coin, currency))
            }
            Self::Video {
                url, id, title, author, ..
            } => {
                *id =
                    video_id(&url.0).ok_or_else(|| laravel::abort_with(422, "Give the address of a YouTube video."))?;
                (*title, *author) = about_video(id).await?;

                Ok(Some(format!("{title}, by {author}")))
            }
            _ => Ok(None),
        }
    }
}

async fn get(address: &str) -> laravel::Result<Value> {
    let response = client::get(address)
        .header("user-agent", AGENT)
        .total_timeout(Duration::from_secs(12))
        .await?;
    if !response.successful() {
        tracing::warn!(address, status = response.status().as_u16(), "a card got no data");
        laravel::abort!(422, "There is no such data. Tell the person or find it in another way.");
    }

    Ok(response.json()?)
}

async fn weather(latitude: f64, longitude: f64) -> laravel::Result<Vec<Hour>> {
    let place = format!("lat={latitude:.2}&lon={longitude:.2}");

    cache::remember(&format!("weather:{place}"), 30.minutes(), async || {
        let found = get(&format!(
            "https://api.met.no/weatherapi/locationforecast/2.0/complete?{place}"
        ))
        .await?;

        Ok(hours_of(&found))
    })
    .await
}

fn hours_of(found: &Value) -> Vec<Hour> {
    let series = found["properties"]["timeseries"].as_array();

    series
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let now = &entry["data"]["instant"]["details"];
            let (hours, next) = [(1, "next_1_hours"), (6, "next_6_hours")]
                .into_iter()
                .find_map(|(hours, name)| entry["data"].get(name).map(|next| (hours, next)))?;
            let at: laravel::time::Timestamp = entry["time"].as_str()?.parse().ok()?;
            let degrees = now["air_temperature"].as_f64()?;

            Some(Hour {
                at: at.as_millisecond(),
                hours,
                degrees,
                feels: now["apparent_air_temperature"].as_f64().unwrap_or(degrees),
                sky: next["summary"]["symbol_code"].as_str()?.to_owned(),
                rain: next["details"]["precipitation_amount"].as_f64().unwrap_or(0.0),
                wind: now["wind_speed"].as_f64().unwrap_or(0.0),
                humidity: now["relative_humidity"].as_f64().unwrap_or(0.0),
            })
        })
        .collect()
}

/// The coldest, the warmest and the rain of every day.
fn days_of(forecast: &[Hour], timezone: &str) -> String {
    let mut days: Vec<(String, f64, f64, f64)> = Vec::new();
    for hour in forecast {
        let Some(day) = laravel::time::Timestamp::from_millisecond(hour.at)
            .ok()
            .and_then(|at| at.in_tz(timezone).ok())
            .map(|at| at.date().to_string())
        else {
            continue;
        };
        match days.last_mut().filter(|known| known.0 == day) {
            Some((_, low, high, rain)) => {
                *low = low.min(hour.degrees);
                *high = high.max(hour.degrees);
                *rain += hour.rain;
            }
            None => days.push((day, hour.degrees, hour.degrees, hour.rain)),
        }
    }
    let now = forecast.first().map_or(String::new(), |hour| {
        format!(
            "now {}°C, feels like {}°C, {}, wind {} m/s",
            hour.degrees, hour.feels, hour.sky, hour.wind
        )
    });
    let days: Vec<String> = days
        .iter()
        .map(|(day, low, high, rain)| format!("{day}: {low}…{high}°C, {rain:.1} mm"))
        .collect();

    format!("{now}; {}", days.join("; "))
}

async fn rates(base: &str, quote: &str) -> laravel::Result<Vec<Rate>> {
    cache::remember(&format!("rates:{base}:{quote}"), 3.hours(), async || {
        let since = laravel::now()
            .date()
            .saturating_sub(laravel::time::Span::new().days(366));
        let found = get(&format!(
            "https://api.frankfurter.dev/v2/rates?from={since}&base={base}&quotes={quote}"
        ))
        .await?;
        let history: Vec<Rate> = serde_json::from_value(found)?;
        laravel::abort_if(history.is_empty(), 422)?;

        Ok(history)
    })
    .await
}

async fn coin_prices(coin: &str, currency: &str) -> laravel::Result<Vec<Rate>> {
    cache::remember(&format!("crypto:{coin}:{currency}"), 5.minutes(), async || {
        let coin = if coin == "BTC" { "XBT" } else { coin };
        let found = get(&format!(
            "https://api.kraken.com/0/public/OHLC?pair={coin}{currency}&interval=1440"
        ))
        .await?;
        let days = found["result"]
            .as_object()
            .and_then(|pairs| pairs.values().find_map(Value::as_array))
            .ok_or_else(|| laravel::abort_with(422, "There is no price for this pair."))?;
        let skip = days.len().saturating_sub(366);

        Ok(days
            .iter()
            .skip(skip)
            .filter_map(|day| {
                let at = laravel::time::Timestamp::from_second(day[0].as_i64()?).ok()?;

                Some(Rate {
                    date: at.in_tz("UTC").ok()?.date().to_string(),
                    rate: day[4].as_str()?.parse().ok()?,
                })
            })
            .collect::<Vec<Rate>>())
    })
    .await
}

fn course(history: &[Rate], base: &str, quote: &str) -> Option<String> {
    let last = history.last()?;
    let ago = |days: usize| history[history.len().saturating_sub(days + 1)].rate;

    Some(format!(
        "1 {base} = {} {quote} on {}, a week ago {}, a month ago {}, a year ago {}",
        last.rate,
        last.date,
        ago(7),
        ago(30),
        history[0].rate
    ))
}

pub fn is_video_id(id: &str) -> bool {
    id.len() == 11
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn video_id(address: &str) -> Option<String> {
    let url = Url::parse(address).ok()?;
    let host = url.host_str()?.trim_start_matches("www.").trim_start_matches("m.");
    let mut path = url.path_segments()?;
    let id = match host {
        "youtu.be" => path.next()?.to_owned(),
        "youtube.com" | "youtube-nocookie.com" => match path.next()? {
            "watch" => url.query_pairs().find(|(name, _)| name == "v")?.1.into_owned(),
            "shorts" | "embed" | "live" => path.next()?.to_owned(),
            _ => return None,
        },
        _ => return None,
    };

    is_video_id(&id).then_some(id)
}

/// Models remember addresses of videos that never were, so the video is looked up before it is shown.
async fn about_video(id: &str) -> laravel::Result<(String, String)> {
    let found = get(&format!(
        "https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={id}"
    ))
    .await
    .map_err(|_| {
        laravel::abort_with(
            422,
            "This video does not exist or cannot be shown here. Find another one.",
        )
    })?;
    let words = |name: &str| found[name].as_str().unwrap_or_default().to_owned();

    Ok((words("title"), words("author_name")))
}

/// Cards with real data for the page that shows them all. One without data today is left out.
pub async fn live_samples() -> Vec<Card> {
    let samples = [
        Card::Weather {
            place: lang::get!("Warsaw").to_string(),
            latitude: 52.23,
            longitude: 21.01,
            timezone: "Europe/Warsaw".to_owned(),
            forecast: Vec::new(),
        },
        Card::Rates {
            base: "EUR".to_owned(),
            quote: "PLN".to_owned(),
            amount: 100.0,
            history: Vec::new(),
        },
        Card::Crypto {
            coin: "BTC".to_owned(),
            currency: "USD".to_owned(),
            history: Vec::new(),
        },
    ];
    let mut shown = Vec::new();
    for mut card in samples {
        if let Err(error) = card.bring().await {
            tracing::warn!(%error, "a sample card has no data");
            continue;
        }
        shown.push(card);
    }

    shown
}

/// The cards of one answer as they were saved in its steps.
pub fn of_steps<'a>(details: impl Iterator<Item = &'a Value>) -> Vec<Value> {
    details.filter_map(|detail| detail.get("card")).cloned().collect()
}

/// What the person has on the last cards, so they can talk about it.
pub async fn for_prompt(chat_id: i64) -> laravel::Result<String> {
    let details = db::query!(
        "SELECT s.detail FROM message_steps s JOIN messages m ON m.id = s.message_id
         WHERE m.chat_id = {chat_id} AND s.tool = {TOOL} AND s.status = 'done' ORDER BY m.id DESC, s.seq DESC LIMIT 4"
    )
    .select_as::<String>()
    .await?;
    let cards: Vec<String> = details
        .iter()
        .filter_map(|detail| serde_json::from_str::<Value>(detail).ok())
        .filter_map(|mut detail| {
            let card = detail["card"].as_object_mut()?;
            card.remove("forecast");
            card.remove("history");

            Some(format!(
                "- {}",
                detail["card"].to_string().chars().take(BRIEF_CHARS).collect::<String>()
            ))
        })
        .collect();
    if cards.is_empty() {
        return Ok(String::new());
    }

    Ok(format!(
        "\n\nThe last cards on the person's screen, the newest first. To change one, show it again:\n{}",
        cards.join("\n")
    ))
}

/// The words of a card for a file, where nothing can be pressed.
pub fn markdown(card: &Value) -> String {
    let mut out = String::new();
    let title = ["title", "place", "word", "competition"]
        .iter()
        .find_map(|name| card[*name].as_str());
    if let Some(title) = title {
        out.push_str(&format!("\n\n**{title}**\n"));
    }
    for (name, value) in card.as_object().into_iter().flatten() {
        let ours = matches!(
            name.as_str(),
            "card" | "title" | "id" | "forecast" | "history" | "before" | "after" | "timezone"
        );
        if ours || value.as_str().is_some_and(|text| Some(text) == title) {
            continue;
        }
        if value.is_number() {
            if let (Some(label), Some(words)) = (label_of(name), plain(value)) {
                out.push_str(&format!("\n- {label}: {words}"));
            }
            continue;
        }
        outline(value, 0, &mut out);
    }

    out
}

fn label_of(field: &str) -> Option<String> {
    let label = match field {
        "portions" => lang::get!("Portions"),
        "minutes" => lang::get!("Minutes"),
        "calories" => lang::get!("kcal"),
        "protein" => lang::get!("Protein"),
        "fat" => lang::get!("Fat"),
        "carbs" => lang::get!("Carbs"),
        "amount" => lang::get!("Amount"),
        "rate" => lang::get!("Rate a year"),
        "years" => lang::get!("Years"),
        "total" => lang::get!("Total"),
        "people" => lang::get!("People"),
        "tip" => lang::get!("Tip"),
        _ => return None,
    };

    Some(label.to_string())
}

fn outline(value: &Value, depth: usize, out: &mut String) {
    let bullet = format!("\n{}- ", "  ".repeat(depth));
    match value {
        Value::Array(items) if items.iter().all(Value::is_number) => {}
        Value::Array(items) => items.iter().for_each(|item| outline(item, depth, out)),
        Value::Object(fields) => {
            let words: Vec<String> = fields.values().filter_map(plain).collect();
            if !words.is_empty() {
                out.push_str(&bullet);
                out.push_str(&words.join(" · "));
            }
            let inner = depth + usize::from(!words.is_empty());
            fields
                .values()
                .filter(|value| value.is_array())
                .for_each(|value| outline(value, inner, out));
        }
        other => {
            if let Some(words) = plain(other) {
                out.push_str(&bullet);
                out.push_str(&words);
            }
        }
    }
}

fn plain(value: &Value) -> Option<String> {
    match value {
        Value::String(text) if !text.is_empty() => Some(text.replace('\n', " ")),
        Value::Number(number) => Some(
            number
                .as_f64()
                .map_or_else(|| number.to_string(), |number| number.to_string()),
        ),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wish(card: &str, data: Value) -> Value {
        json!({ "card": card, "data": data.to_string() })
    }

    #[test]
    fn a_card_with_wrong_data_is_explained() {
        for (card, data, words) in [
            ("dragon", json!({}), "unknown variant"),
            ("timer", json!({ "title": "Tea", "phases": [] }), "1 to 60 items"),
            (
                "chart",
                json!({ "title": "A", "look": "bar", "labels": ["a", "b"], "series": [{ "name": "x", "values": [1] }] }),
                "as many values",
            ),
            (
                "quiz",
                json!({ "title": "A", "questions": [{ "question": "?", "options": ["a"], "right": 1 }] }),
                "index",
            ),
            (
                "clock",
                json!({ "title": "A", "cities": [{ "name": "Rome", "timezone": "Europe/Nowhere" }] }),
                "time zone",
            ),
            (
                "places",
                json!({ "title": "A", "places": [{ "name": "B", "kind": "cafe", "address": "C", "link": "javascript:alert(1)" }] }),
                "full address",
            ),
            (
                "units",
                json!({ "quantity": "length", "from": "km", "to": "kg", "amount": 1 }),
                "km",
            ),
        ] {
            let problem = read(&wish(card, data)).unwrap_err();

            assert!(problem.contains(words), "{card}: {problem}");
        }
    }

    #[test]
    fn a_model_cannot_make_up_live_data() {
        let made_up = json!({ "base": "EUR", "quote": "PLN", "history": [{ "date": "2026-01-01", "rate": 9 }] });
        let Ok(Card::Rates { history, amount, .. }) = read(&wish("rates", made_up)) else {
            panic!("the card is right");
        };

        assert!(history.is_empty());
        assert!((amount - 1.0).abs() < f64::EPSILON);
    }

    #[test]
    fn videos_are_known_by_their_address() {
        for address in [
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=3",
            "https://youtu.be/aqz-KE-bpKQ",
            "https://m.youtube.com/shorts/aqz-KE-bpKQ",
        ] {
            assert_eq!(video_id(address).as_deref(), Some("aqz-KE-bpKQ"));
        }
        assert_eq!(video_id("https://example.com/watch?v=aqz-KE-bpKQ"), None);
        assert_eq!(video_id("https://youtu.be/../../etc"), None);
    }

    #[test]
    fn a_file_keeps_the_words_of_a_card() {
        let card = json!({
            "card": "recipe", "title": "Soup", "note": null,
            "ingredients": [{ "name": "Beet", "amount": 200.0, "unit": "g" }], "steps": [{ "text": "Boil" }],
        });
        let text = markdown(&card);

        assert!(text.contains("**Soup**") && text.contains("Beet") && text.contains("200") && text.contains("- Boil"));
        assert!(!text.contains("recipe"));
    }
}
