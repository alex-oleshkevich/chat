use std::time::{Duration, Instant};

use laravel::ai::{self, Usage};
use laravel::prelude::*;
use laravel::{db, lang, storage, str};
use serde::Serialize;

use crate::actions::files::{FileKind, StoredFile};
use crate::actions::media::{self, Drawn, Picture};
use crate::actions::videos::{self, Fate, Scene};
use crate::actions::voice::{self, Said, playable};
use crate::actions::{budgets, meanings};
use crate::models::{AiModel, Job, ProviderKind};
use crate::support::clock::now_ms;
use crate::support::price::estimate_tokens;
use crate::support::turn;

const MOST_TOKENS: u32 = 4_000;
const SEARCH_NANO: i64 = 10_000_000;
const PIECE_NANO: i64 = 100_000_000;
const SHORT_SCENE: u32 = 4;
const LOOK_EVERY: Duration = Duration::from_secs(2);
const LONGEST_FILM: Duration = Duration::from_secs(320);

/// What the operator gives to a model to see how it does its work.
pub struct Sample {
    pub job: Job,
    pub text: String,
    /// What to compare the text with, a line for each.
    pub lines: String,
    /// The type and the content of a recording or a picture.
    pub file: Option<(String, Vec<u8>)>,
}

#[derive(Serialize)]
pub struct Trial {
    ms: u64,
    cost_nano: i64,
    result: Option<Made>,
    refusal: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", content = "data", rename_all = "snake_case")]
pub enum Made {
    Text(String),
    Picture(String),
    Sound(String),
    Film(String),
    Pages(Vec<Page>),
    Lines(Vec<Line>),
}

#[derive(Serialize)]
pub struct Page {
    title: String,
    url: String,
}

#[derive(Serialize)]
pub struct Line {
    text: String,
    near: f32,
}

/// An answer that came, good or empty.
struct Answer {
    made: Option<Made>,
    /// What the model said instead of the work.
    words: String,
    cost: Option<i64>,
    /// A better guess of the price than the one made before the work.
    guess: Option<i64>,
    /// The request whose price is known only later.
    request_id: Option<String>,
}

impl Answer {
    fn new(made: Made, cost: Option<i64>) -> Self {
        Self {
            made: Some(made),
            words: String::new(),
            cost,
            guess: None,
            request_id: None,
        }
    }

    /// Without a price in the answer nothing was made and nothing is paid.
    fn empty(words: String, cost: Option<i64>) -> Self {
        Self {
            made: None,
            words,
            cost: cost.or(Some(0)),
            guess: None,
            request_id: None,
        }
    }
}

/// Gives the sample to the model. The service pays, and no plan is touched.
pub async fn run(model: &AiModel, sample: Sample) -> laravel::Result<Trial> {
    let expected = expected(model, &sample);
    let id = set_aside(model, expected).await?;
    let began = Instant::now();
    let answer = give(model, sample).await;
    let ms = u64::try_from(began.elapsed().as_millis())?;
    let answer = match answer {
        Ok(answer) => answer,
        Err(error) => {
            let cost_nano = settle(id, media::cost_of(&error), 0).await?;

            return Ok(Trial {
                ms,
                cost_nano,
                result: None,
                refusal: Some(media::reason_of(&error)),
            });
        }
    };
    let cost = match answer.cost {
        Some(cost) => Some(cost),
        None => voice::bill(model, answer.request_id).await?,
    };
    let cost_nano = settle(id, cost, answer.guess.unwrap_or(expected)).await?;
    let refusal = answer.made.is_none().then(|| {
        if answer.words.trim().is_empty() {
            lang::get!("The model returned nothing.").to_string()
        } else {
            answer.words
        }
    });

    Ok(Trial {
        ms,
        cost_nano,
        result: answer.made,
        refusal,
    })
}

/// Two trials at once must not spend the same money of the day.
async fn set_aside(model: &AiModel, nano: i64) -> laravel::Result<i64> {
    let now = now_ms();

    turn::write(async |_| {
        if budgets::left_today().await? < nano {
            laravel::abort!(
                409,
                "{}",
                lang::get!("The service is at capacity today. Please try again later.")
            );
        }

        db::query!(
            "INSERT INTO model_trials (provider_kind, provider_name, model_name, hold_nano, created_at)
             VALUES ({model.kind}, {model.provider_name}, {model.name}, {nano}, {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)
    })
    .await
}

/// Without a price from the provider the guess stays the price.
async fn settle(id: i64, cost: Option<i64>, guess: i64) -> laravel::Result<i64> {
    let (nano, source) = cost.map_or((guess, "estimated"), |cost| (cost, "provider"));
    if nano == 0 {
        db::query!("DELETE FROM model_trials WHERE id = {id}").delete().await?;
    } else {
        db::query!("UPDATE model_trials SET cost_nano = {nano}, cost_source = {source} WHERE id = {id}")
            .update()
            .await?;
    }

    Ok(nano)
}

/// The price when the provider names none.
fn expected(model: &AiModel, sample: &Sample) -> i64 {
    let letters = sample.text.chars().count() + sample.lines.chars().count();

    match sample.job {
        Job::Chat | Job::Fast | Job::Free | Job::Research => model.price().cost_nano(&Usage {
            input_tokens: estimate_tokens(letters),
            output_tokens: u64::from(MOST_TOKENS),
            ..Usage::default()
        }),
        Job::Embedding => model.price().cost_nano(&Usage {
            input_tokens: estimate_tokens(letters),
            ..Usage::default()
        }),
        Job::Search => SEARCH_NANO,
        Job::Image | Job::ImageEdit | Job::Music => model.unit_nano.unwrap_or(PIECE_NANO),
        Job::Video => videos::price(model, videos::length(model, SHORT_SCENE)),
        Job::Speech => voice::price_of_reading(model, &sample.text),
        Job::Transcription => sample
            .file
            .as_ref()
            .map_or(0, |(_, bytes)| voice::price_of_listening(model, bytes)),
    }
}

async fn give(model: &AiModel, sample: Sample) -> laravel::Result<Answer> {
    let Sample { job, text, lines, file } = sample;

    match job {
        Job::Chat | Job::Fast | Job::Free | Job::Research => {
            let price = model.price();
            let (words, cost) = if matches!(model.kind, ProviderKind::Openai | ProviderKind::Anthropic) {
                let answer = ai::prompt(&text)
                    .provider(model.target()?)
                    .model(model.slug.as_str())
                    .max_tokens(MOST_TOKENS)
                    .timeout(2.minutes())
                    .await
                    .map_err(|error| media::silent(model, &error))?;
                let cost = (answer.usage.total_tokens() > 0).then(|| price.cost_nano(&answer.usage));

                (answer.output, cost)
            } else {
                // The SDK takes an error with the status of a success for an empty answer.
                media::ask_for_words(model, &text, MOST_TOKENS).await?
            };
            if words.trim().is_empty() {
                return Ok(Answer::empty(String::new(), cost));
            }
            let guess = price.cost_nano(&Usage {
                input_tokens: estimate_tokens(text.chars().count()),
                output_tokens: estimate_tokens(words.chars().count()),
                ..Usage::default()
            });

            Ok(Answer {
                guess: Some(guess),
                ..Answer::new(Made::Text(words), cost)
            })
        }
        Job::Search => {
            let (pages, cost) = media::ask_for_pages(model, &text).await?;
            let pages = pages
                .into_iter()
                .map(|page| Page {
                    title: page.title,
                    url: page.url,
                })
                .collect();

            Ok(Answer::new(Made::Pages(pages), cost))
        }
        Job::Image => draw(model, &text, Vec::new()).await,
        Job::ImageEdit => change(model, &text, file.or_abort(422)?).await,
        Job::Video => film(model, &text).await,
        Job::Speech => {
            let manner = voice::usual_manner(model).await?;
            let Said {
                sound,
                mime,
                request_id,
            } = voice::pronounce(model, &manner, &text).await?;

            Ok(Answer {
                request_id,
                ..Answer::new(Made::Sound(playable(&sound, mime)), None)
            })
        }
        Job::Transcription => {
            let (mime, bytes) = file.or_abort(422)?;
            let (words, cost) = voice::transcribe(model, &mime, bytes).await?;

            Ok(Answer::new(Made::Text(words.trim().to_owned()), cost))
        }
        Job::Embedding => {
            let lines: Vec<&str> = lines.lines().map(str::trim).filter(|line| !line.is_empty()).collect();
            let (near, cost) = meanings::compare(model, &text, &lines).await?;
            let mut lines: Vec<Line> = lines
                .into_iter()
                .zip(near)
                .map(|(text, near)| Line {
                    text: text.to_owned(),
                    near,
                })
                .collect();
            lines.sort_by(|one, other| other.near.total_cmp(&one.near));

            Ok(Answer::new(Made::Lines(lines), cost))
        }
        Job::Music => {
            let song = media::ask_for_song(model, &text).await?;
            if song.sound.is_empty() {
                return Ok(Answer::empty(song.words, song.cost));
            }

            Ok(Answer::new(Made::Sound(playable(&song.sound, song.mime())), song.cost))
        }
    }
}

async fn draw(model: &AiModel, prompt: &str, from: Vec<StoredFile>) -> laravel::Result<Answer> {
    let picture = Picture {
        prompt,
        shape: None,
        from,
        place: None,
        label: None,
    };
    let Drawn { bytes, cost } = media::ask_for_picture(model, &picture).await?;
    if bytes.is_empty() {
        return Ok(Answer::empty(String::new(), cost));
    }
    let mime = image::guess_format(&bytes).map_or("image/png", |format| format.to_mime_type());

    Ok(Answer::new(Made::Picture(playable(&bytes, mime)), cost))
}

/// Models take pictures from the storage, so this one lies there while it is needed.
async fn change(model: &AiModel, prompt: &str, (mime, bytes): (String, Vec<u8>)) -> laravel::Result<Answer> {
    let file = StoredFile {
        id: 0,
        uid: str::ulid().to_string().to_lowercase(),
        name: "picture".to_owned(),
        mime,
        kind: FileKind::Image,
        bytes: i64::try_from(bytes.len())?,
        width: None,
        height: None,
        origin: "upload".to_owned(),
        text: None,
        note: None,
    };
    let path = file.path();
    storage::put(&path, bytes).await?;
    let answer = draw(model, prompt, vec![file]).await;
    storage::delete(&path).await?;

    answer
}

async fn film(model: &AiModel, prompt: &str) -> laravel::Result<Answer> {
    let scene = Scene {
        prompt,
        seconds: videos::length(model, SHORT_SCENE),
        shape: None,
        first: None,
    };
    let remote_id = videos::ask(model, &scene).await?;
    let began = Instant::now();
    let mut broken = None;
    while began.elapsed() < LONGEST_FILM {
        tokio::time::sleep(LOOK_EVERY).await;
        match videos::look(model, &remote_id).await {
            Ok(Fate::Ready { bytes, cost }) => {
                return Ok(Answer::new(Made::Film(playable(&bytes, "video/mp4")), cost));
            }
            Ok(Fate::Failed { reason, cost }) => return Ok(Answer::empty(reason, cost)),
            Ok(Fate::Waiting) => {}
            Err(error) => {
                tracing::warn!(%error, model = model.slug, "a trial video was not checked");
                // A connection lost later must not hide what the finished video cost.
                if media::cost_of(&error).is_some() || broken.as_ref().and_then(media::cost_of).is_none() {
                    broken = Some(error);
                }
            }
        }
    }

    // It is made and paid all the same.
    Ok(Answer {
        made: None,
        words: broken.as_ref().map_or_else(
            || lang::get!("The video was not ready in five minutes.").to_string(),
            media::reason_of,
        ),
        cost: broken.as_ref().and_then(media::cost_of),
        guess: None,
        request_id: None,
    })
}
