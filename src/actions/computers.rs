use crate::actions::{budgets::month_start_ms, plans};
use crate::support::clock::now_ms;
use laravel::http::client;
use laravel::{crypt, db, str};
use serde_json::json;
use std::time::{Duration, Instant};

const API: &str = "https://api.sprites.dev/v1/sprites";
const RESERVE: i64 = 60;

struct Sprites(String);

#[derive(serde::Deserialize)]
struct Usage {
    partial: bool,
    usage: Vec<Meter>,
}

#[derive(serde::Deserialize)]
struct Meter {
    sprite_ref: String,
    cpu_time_sec: f64,
    reserved_memory_byte_sec: f64,
    #[serde(default)]
    hot_storage_byte_sec: f64,
    #[serde(default)]
    storage_byte_sec: f64,
}

impl Meter {
    fn nano(&self) -> f64 {
        // https://fly.io/pricing — USD per CPU-hour and GiB-hour, before credits.
        let storage = self.hot_storage_byte_sec * 0.000683 + self.storage_byte_sec * 0.000027;
        (self.cpu_time_sec * 0.0385 + (self.reserved_memory_byte_sec * 0.021875 + storage) / 1_073_741_824.0) * 1e9
            / 3600.0
    }
}

#[derive(serde::Serialize)]
pub struct MachineCost {
    pub nano: i64,
    pub partial: bool,
}

pub async fn cost(user_id: Option<i64>, start: i64, end: i64) -> laravel::Result<Option<MachineCost>> {
    let names = db::query!(
        "SELECT computer_name FROM users WHERE computer_name IS NOT NULL AND ({user_id} IS NULL OR id={user_id})"
    )
    .select_as::<String>()
    .await?
    .into_iter()
    .collect::<std::collections::HashSet<_>>();
    let end = end.min(now_ms());
    if names.is_empty() || start >= end {
        return Ok(Some(MachineCost {
            nano: 0,
            partial: false,
        }));
    }
    let Some(sealed) = db::query!("SELECT sprites_token FROM platform WHERE sprites_token IS NOT NULL")
        .scalar::<String>()
        .await?
    else {
        return Ok(None);
    };
    let stamp = |ms| {
        laravel::time::Timestamp::from_millisecond(ms)
            .ok()
            .map(|t| t.to_string())
    };
    let (Some(start), Some(end)) = (stamp(start), stamp(end)) else {
        return Ok(None);
    };
    let Ok(token) = crypt::decrypt_string(&sealed) else {
        return Ok(None);
    };
    let response = client::get("https://api.sprites.dev/v1/usage")
        .token(&token)
        .header("Sprites-Api-Version", "2026-12-01")
        .query([("start", start.as_str()), ("end", end.as_str()), ("group_by", "sprite")])
        .total_timeout(Duration::from_secs(4))
        .await;
    let Some(usage) = response
        .ok()
        .filter(|r| r.successful())
        .and_then(|r| r.json::<Usage>().ok())
    else {
        return Ok(None);
    };
    let nano = usage
        .usage
        .iter()
        .filter(|m| names.contains(m.sprite_ref.strip_prefix("default/").unwrap_or(&m.sprite_ref)))
        .map(Meter::nano)
        .sum::<f64>();
    Ok(Some(MachineCost {
        nano: nano.round() as i64,
        partial: usage.partial,
    }))
}

pub async fn check(token: &str) -> laravel::Result<()> {
    let response = client::get(API)
        .query([("max_results", "1")])
        .token(token)
        .total_timeout(Duration::from_secs(10))
        .await?;
    if !response.successful() {
        laravel::abort!(422, "Fly Sprites connection failed");
    }
    Ok(())
}

trait Computer {
    async fn delete(&self, name: &str) -> laravel::Result<()>;
    async fn execute(&self, name: &str, command: &str) -> laravel::Result<String>;
}

impl Computer for Sprites {
    async fn delete(&self, name: &str) -> laravel::Result<()> {
        let response = client::delete(format!("{API}/{name}"))
            .token(&self.0)
            .total_timeout(Duration::from_secs(15))
            .await?;
        if response.status().as_u16() != 404 {
            response.ensure_successful()?;
        }
        Ok(())
    }

    async fn execute(&self, name: &str, command: &str) -> laravel::Result<String> {
        let url = format!("{API}/{name}");
        let limit = Duration::from_secs(10);
        let status = client::get(&url).token(&self.0).total_timeout(limit).await?;
        let sprite = if status.status().as_u16() == 404 {
            // Scoped tokens reject explicit URL settings. Verify Fly's private default below.
            client::post(API)
                .token(&self.0)
                .total_timeout(limit)
                .json(&json!({"name":name}))
                .await?
        } else {
            status
        };
        let details: serde_json::Value = sprite.ensure_successful()?.json()?;
        if details["url_settings"]["auth"] != "sprite" {
            laravel::abort!(502, "Fly Sprite must be private");
        }
        // Keep the command out of URLs and read plain output instead of the multiplexed exec stream.
        let path = format!("/tmp/run-{}", str::ulid());
        let script = format!(
            "umask 077; timeout -k 1 25 bash -s 2>&1 | dd bs=32768 count=1 iflag=fullblock status=none > {path}; printf '\\n[exit %s]\\n' \"${{PIPESTATUS[0]}}\" >> {path}"
        );
        client::post(format!("{url}/exec"))
            .token(&self.0)
            .total_timeout(Duration::from_secs(35))
            .query([
                ("cmd", "bash"),
                ("cmd", "-c"),
                ("cmd", script.as_str()),
                ("stdin", "true"),
            ])
            .body(command.to_owned(), "application/octet-stream")
            .await?
            .ensure_successful()?;
        let output = client::get(format!("{url}/fs/read"))
            .token(&self.0)
            .query([("path", path.as_str())])
            .total_timeout(Duration::from_secs(5))
            .await?
            .ensure_successful()?;
        Ok(output.text().into_owned())
    }
}

pub fn hours(standing: &plans::Standing) -> i64 {
    let Some(sub) = &standing.subscription else { return 0 };
    if sub.state != "active" || sub.period_end <= now_ms() {
        return 0;
    }
    standing.plan.as_ref().map_or(0, |p| p.computer_hours)
}

pub async fn run(user_id: i64, command: &str) -> laravel::Result<String> {
    let budget = hours(&plans::standing(user_id).await?) * 3600;
    if budget == 0 {
        laravel::abort!(403, "Computer access is disabled");
    }
    let sealed = db::query!("SELECT sprites_token FROM platform WHERE computers_enabled AND sprites_token IS NOT NULL")
        .scalar::<String>()
        .await?
        .ok_or_else(|| laravel::abort_with(403, "Computers disabled"))?;
    let provider = Sprites(crypt::decrypt_string(&sealed)?);
    execute(&provider, user_id, budget, command).await
}

async fn execute(provider: &impl Computer, user_id: i64, budget: i64, command: &str) -> laravel::Result<String> {
    let generated = format!("chat-{}", str::ulid().to_string().to_lowercase());
    let name = db::query!(
        "UPDATE users SET computer_name=coalesce(computer_name,{generated}) WHERE id={user_id} AND blocked_at IS NULL AND computer_closed=0 RETURNING computer_name"
    )
        .scalar::<String>().await?.ok_or_else(||laravel::abort_with(403,"Access denied"))?;
    let (now, start) = (now_ms(), month_start_ms());
    let id = db::query!(
        "INSERT INTO computer_runs(user_id,started_at,seconds)
        SELECT {user_id},{now},{RESERVE} WHERE
        (SELECT coalesce(sum(seconds),0) FROM computer_runs WHERE user_id={user_id} AND started_at>={start})+{RESERVE}<={budget}
        AND NOT EXISTS (SELECT 1 FROM computer_runs WHERE user_id={user_id} AND seconds={RESERVE} AND started_at>{now}-60000)
        RETURNING id"
    ).insert_returning_id().await?.ok_or_else(||laravel::abort_with(409,"Computer busy or monthly limit reached"))?;
    let began = Instant::now();
    let result = provider.execute(&name, command).await;
    let seconds = (began.elapsed().as_secs() as i64 + 1).min(RESERVE);
    db::query!("UPDATE computer_runs SET seconds={seconds} WHERE id={id}")
        .update()
        .await?;
    result.map_err(|_| laravel::abort_with(502, "Fly Sprites did not respond"))
}

/// Closing an account removes its disk. Cancelling a subscription only suspends access.
pub async fn remove_closed() -> laravel::Result<()> {
    let names = db::query!("SELECT computer_name FROM users WHERE computer_name IS NOT NULL AND computer_closed=1")
        .select_as::<String>()
        .await?;
    if names.is_empty() {
        return Ok(());
    }
    let Some(token) = db::query!("SELECT sprites_token FROM platform WHERE sprites_token IS NOT NULL")
        .scalar::<String>()
        .await?
    else {
        return Ok(());
    };
    let provider = Sprites(crypt::decrypt_string(&token)?);
    for name in names {
        if provider.delete(&name).await.is_err() {
            tracing::warn!("Failed to delete a closed account's computer");
            continue;
        }
        db::query!("UPDATE users SET computer_name=NULL WHERE computer_name={name} AND computer_closed=1")
            .update()
            .await?;
    }
    Ok(())
}
