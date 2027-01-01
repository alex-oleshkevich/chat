use crate::actions::charges::{self, Hold};
use crate::actions::{code, plans};
use crate::support::clock::now_ms;
use base64::prelude::{BASE64_STANDARD, Engine};
use laravel::http::client;
use laravel::{crypt, db, lang, str, task};
use serde_json::json;
use std::time::{Duration, Instant};

const API: &str = "https://api.sprites.dev/v1/sprites";
const RESERVE: i64 = 60;
/// The first program also waits while its libraries are installed.
const CODE_RESERVE: i64 = 300;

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
        "SELECT computer_name FROM users WHERE computer_name IS NOT NULL AND ({user_id}::bigint IS NULL OR id={user_id})
         UNION SELECT sprite FROM computer_runs WHERE sprite IS NOT NULL AND ({user_id}::bigint IS NULL OR user_id={user_id})
         AND started_at < {end}"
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
    let Some(sealed) = db::query!("SELECT coalesce(sprites_usage_token,sprites_token) FROM platform WHERE coalesce(sprites_usage_token,sprites_token) IS NOT NULL")
        .scalar::<String>()
        .await?
    else {
        return Ok(None);
    };
    let Ok(token) = crypt::decrypt_string(&sealed) else {
        return Ok(None);
    };
    let Some(usage) = usage(&token, start, end).await else {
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

async fn usage(token: &str, start: i64, end: i64) -> Option<Usage> {
    let stamp = |ms| {
        laravel::time::Timestamp::from_millisecond(ms)
            .ok()
            .map(|t| t.to_string())
    };
    let (start, end) = (stamp(start)?, stamp(end)?);
    let response = client::get("https://api.sprites.dev/v1/usage")
        .token(token)
        .header("Sprites-Api-Version", "2026-12-01")
        .query([("start", start.as_str()), ("end", end.as_str()), ("group_by", "sprite")])
        .total_timeout(Duration::from_secs(4))
        .await
        .ok()?;
    if !response.successful() {
        tracing::warn!(status = response.status().as_u16(), "Fly usage request failed");
        return None;
    }
    response.json().ok()
}

pub async fn check_usage(token: &str) -> laravel::Result<()> {
    let now = now_ms();
    if usage(token, now - 3600000, now).await.is_none() {
        laravel::abort!(422, "Fly usage token cannot read organization usage");
    }
    Ok(())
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
    async fn stop(&self, name: &str) -> laravel::Result<()>;
    async fn delete(&self, name: &str) -> laravel::Result<()>;
    async fn prepare(&self, name: &str) -> laravel::Result<()>;
    async fn execute(&self, name: &str, command: &str) -> laravel::Result<String>;
    async fn run_code(&self, name: &str, parcel: Vec<u8>) -> laravel::Result<Vec<u8>>;
}

fn checked(response: client::Response, operation: &str) -> laravel::Result<client::Response> {
    if !response.successful() {
        laravel::abort!(
            502,
            "Fly Sprites {} failed (HTTP {})",
            operation,
            response.status().as_u16()
        );
    }
    Ok(response)
}

impl Computer for Sprites {
    async fn stop(&self, name: &str) -> laravel::Result<()> {
        let response = client::post(format!("{API}/{name}/stop"))
            .token(&self.0)
            .header("Sprites-Api-Version", "2026-12-01")
            .json(json!({"cold":true, "shutdown_timeout_ms":10000}))
            .total_timeout(Duration::from_secs(15))
            .await
            .map_err(|_| laravel::abort_with(502, "Fly Sprites shutdown failed"))?;
        if response.status().as_u16() != 404 {
            checked(response, "shutdown")?;
        }
        Ok(())
    }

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

    async fn prepare(&self, name: &str) -> laravel::Result<()> {
        let url = format!("{API}/{name}");
        let limit = Duration::from_secs(10);
        let status = client::get(&url)
            .token(&self.0)
            .total_timeout(limit)
            .await
            .map_err(|_| laravel::abort_with(502, "Fly Sprites lookup failed"))?;
        let sprite = if status.status().as_u16() == 404 {
            // Scoped tokens reject explicit URL settings. Verify Fly's private default below.
            let created = client::post(API)
                .token(&self.0)
                .total_timeout(limit)
                .json(json!({"name":name}))
                .await
                .map_err(|_| laravel::abort_with(502, "Fly Sprites creation failed"))?;
            checked(created, "creation")?
        } else {
            checked(status, "lookup")?
        };
        let details: serde_json::Value = sprite
            .json()
            .map_err(|_| laravel::abort_with(502, "Invalid Fly Sprite metadata"))?;
        if details["url_settings"]["auth"] != "sprite" {
            laravel::abort!(502, "Fly Sprite must be private");
        }
        Ok(())
    }

    async fn execute(&self, name: &str, command: &str) -> laravel::Result<String> {
        // Sprites 2 has no /fs/read. Base64 separates arbitrary output from exec's stream bytes.
        // Drain the remainder so a verbose command can finish without SIGPIPE.
        let script = r#"umask 077; timeout -k 1 25 bash -s 2>&1 | { dd bs=32769 count=1 iflag=fullblock status=none; dd of=/dev/null status=none; } | base64 -w0; exit "${PIPESTATUS[0]}""#;
        let limit = Duration::from_secs(35);
        let (output, exit) = self.shell(name, script, command.as_bytes().to_vec(), limit).await?;
        let text = String::from_utf8_lossy(&output[..output.len().min(32768)]);
        let truncated = if output.len() > 32768 {
            "\n[output truncated]"
        } else {
            ""
        };
        Ok(format!("{text}{truncated}\n[exit {exit}]\n"))
    }

    async fn run_code(&self, name: &str, parcel: Vec<u8>) -> laravel::Result<Vec<u8>> {
        let limit = Duration::from_secs(CODE_RESERVE.unsigned_abs() - 10);
        let (output, exit) = self.shell(name, code::UNPACK, parcel, limit).await?;
        if exit != 0 {
            tracing::warn!(exit, "a program could not be started on a computer");
            laravel::abort!(502, "{}", lang::get!("The computer could not run the program"));
        }

        Ok(output)
    }
}

impl Sprites {
    /// Runs a script that prints base64 and gives back what it meant and its exit code.
    async fn shell(&self, name: &str, script: &str, input: Vec<u8>, limit: Duration) -> laravel::Result<(Vec<u8>, u8)> {
        let execution = client::post(format!("{API}/{name}/exec"))
            .token(&self.0)
            .total_timeout(limit)
            .query([("cmd", "bash"), ("cmd", "-c"), ("cmd", script), ("stdin", "true")])
            .body(input, "application/octet-stream")
            .await
            .map_err(|_| laravel::abort_with(502, "Fly Sprites command request failed"))?;
        let response = checked(execution, "command")?;
        let [frames @ .., 3, exit] = response.bytes().as_ref() else {
            laravel::abort!(502, "Incomplete Fly Sprites command response");
        };
        let encoded: Vec<_> = frames.iter().copied().filter(|byte| *byte != 1).collect();
        let output = BASE64_STANDARD
            .decode(encoded)
            .map_err(|_| laravel::abort_with(502, "Invalid Fly Sprites output"))?;

        Ok((output, *exit))
    }
}

pub fn hours(standing: &plans::Standing) -> i64 {
    let Some(sub) = &standing.subscription else { return 0 };
    if sub.state != "active" || sub.period_end <= now_ms() {
        return 0;
    }
    standing.plan.as_ref().map_or(0, |p| p.computer_hours)
}

/// Whether the person has a computer the model may count on.
pub async fn available(user_id: i64) -> laravel::Result<bool> {
    let connected =
        db::query!("SELECT EXISTS (SELECT 1 FROM platform WHERE computers_enabled AND sprites_token IS NOT NULL)")
            .scalar::<bool>()
            .await?;

    Ok(connected.unwrap_or(false) && hours(&plans::standing(user_id).await?) > 0)
}

pub async fn run(user_id: i64, command: &str) -> laravel::Result<String> {
    let (provider, budget) = provider(user_id).await?;

    on_computer(&provider, user_id, budget, RESERVE, async |name| {
        provider.execute(name, command).await
    })
    .await
}

/// Runs a program packed by `code` and gives back its packed results.
pub async fn run_code(user_id: i64, parcel: Vec<u8>) -> laravel::Result<Vec<u8>> {
    let (provider, budget) = provider(user_id).await?;

    // A person who stops the answer must not leave the computer awake and pay for the whole reserve.
    task::spawn(async move {
        on_computer(&provider, user_id, budget, CODE_RESERVE, async |name| {
            provider.run_code(name, parcel).await
        })
        .await
    })
    .await?
}

/// The seconds a plan gives, counted from the start of its paid period.
struct Budget {
    seconds: i64,
    since: i64,
}

async fn provider(user_id: i64) -> laravel::Result<(Sprites, Budget)> {
    let standing = plans::standing(user_id).await?;
    let budget = Budget {
        seconds: hours(&standing) * 3600,
        since: standing.since,
    };
    if budget.seconds == 0 {
        laravel::abort!(403, "Computer access is disabled");
    }
    let sealed = db::query!("SELECT sprites_token FROM platform WHERE computers_enabled AND sprites_token IS NOT NULL")
        .scalar::<String>()
        .await?
        .ok_or_else(|| laravel::abort_with(403, "Computers disabled"))?;

    Ok((Sprites(crypt::decrypt_string(&sealed)?), budget))
}

/// Wakes the computer, does the work and puts it to sleep. No more than `reserve` seconds are taken from the plan.
async fn on_computer<T>(
    provider: &impl Computer,
    user_id: i64,
    Budget { seconds: budget, since }: Budget,
    reserve: i64,
    work: impl AsyncFnOnce(&str) -> laravel::Result<T>,
) -> laravel::Result<T> {
    let generated = format!("chat-{}", str::ulid().to_string().to_lowercase());
    let name = db::query!(
        "UPDATE users SET computer_name=coalesce(computer_name,{generated}) WHERE id={user_id} AND blocked_at IS NULL AND NOT computer_closed RETURNING computer_name"
    )
        .scalar::<String>().await?.ok_or_else(||laravel::abort_with(403,"Access denied"))?;
    let now = now_ms();
    let id = db::query!(
        "INSERT INTO computer_runs(user_id,started_at,seconds,sprite,pending)
        SELECT {user_id},{now},0,{name},true WHERE
        (SELECT coalesce(sum(seconds),0) FROM computer_runs WHERE user_id={user_id} AND started_at>={since})+{reserve}<={budget}
        AND NOT EXISTS (SELECT 1 FROM computer_runs WHERE user_id={user_id} AND pending)
        ON CONFLICT DO NOTHING RETURNING id"
    ).insert_returning_id().await?.ok_or_else(||laravel::abort_with(409,"Computer busy or monthly limit reached"))?;
    let hour = db::query!("SELECT computer_hour_nano FROM platform")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);
    let price = |seconds: i64| hour * seconds / 3600;
    let hold = match charges::hold_computer(user_id, price(reserve)).await {
        Ok(hold) => hold,
        Err(error) => {
            db::query!("DELETE FROM computer_runs WHERE id={id}").delete().await?;
            return Err(error);
        }
    };
    if let Err(error) = provider.prepare(&name).await {
        hold.free("error").await?;
        db::query!("UPDATE computer_runs SET pending=false WHERE id={id}")
            .update()
            .await?;
        return Err(error);
    }
    // Reserve only at dispatch. A disconnected request must not refund a command already sent.
    db::query!("UPDATE computer_runs SET seconds={reserve} WHERE id={id}")
        .update()
        .await?;
    let began = Instant::now();
    let result = work(&name).await;
    let seconds = (began.elapsed().as_secs() as i64 + 1).min(reserve);
    let shutdown = provider.stop(&name).await;
    let pending = shutdown.is_err();
    db::query!("UPDATE computer_runs SET seconds={seconds},pending={pending} WHERE id={id}")
        .update()
        .await?;
    // Fly tells the real price only for a whole hour, so the dearest one is written down.
    Hold::resume(hold.id(), price(seconds))
        .paid("seconds", seconds, None)
        .await?;
    let output = result?;
    shutdown?;
    Ok(output)
}

// A disconnected client or a failed stop must not leave a running Sprite unaccounted for.
pub async fn stop_abandoned() -> laravel::Result<()> {
    let cutoff = now_ms() - 30_000;
    let names = db::query!(
        "SELECT sprite FROM computer_runs WHERE pending AND started_at+greatest(seconds,{RESERVE})*1000<{cutoff}"
    )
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
        if provider.stop(&name).await.is_err() {
            tracing::warn!("Failed to stop an abandoned Sprite");
            continue;
        }
        db::query!("UPDATE computer_runs SET pending=false WHERE sprite={name} AND pending AND started_at+greatest(seconds,{RESERVE})*1000<{cutoff}")
            .update()
            .await?;
    }
    Ok(())
}

/// Closing an account removes its disk. Cancelling a subscription only suspends access.
pub async fn remove_closed() -> laravel::Result<()> {
    let names = db::query!("SELECT computer_name FROM users WHERE computer_name IS NOT NULL AND computer_closed")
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
        db::query!("UPDATE users SET computer_name=NULL WHERE computer_name={name} AND computer_closed")
            .update()
            .await?;
    }
    Ok(())
}
