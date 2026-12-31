use std::time::Duration;

use laravel::prelude::*;
use laravel::{db, lang};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::chats;
use crate::actions::loops;
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::tools::Desk;
use crate::support::live::Live;
use crate::support::turn;

const IN_CHAT: Duration = Duration::from_secs(30 * 60);
const UNATTENDED: Duration = Duration::from_secs(8 * 60 * 60);
// A person who looks at the chat sees the question there and needs no notice.
const NOTICE_AFTER: Duration = Duration::from_secs(20);

/// What exactly is going to happen, in the words the person reads before saying yes.
#[derive(Clone, Debug, Serialize)]
pub struct Ask {
    pub title: String,
    pub rows: Vec<Row>,
    /// Where it goes: the service and its address.
    pub to: String,
    /// It deletes or changes something that cannot be returned.
    pub destroys: bool,
    /// Everyone in the chat will see what comes back.
    pub seen_by_all: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct Row {
    pub label: String,
    pub value: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decision {
    Allowed,
    Refused,
    Silent,
}

impl Decision {
    /// What the model is told when the action did not happen.
    pub fn refusal(self) -> Option<&'static str> {
        match self {
            Self::Allowed => None,
            Self::Refused => {
                Some("The person said no. Nothing was done. Do not try again, ask what they want instead.")
            }
            Self::Silent => Some("The person did not answer in time. Nothing was done. Say what is waiting for them."),
        }
    }
}

pub fn rows_of(input: &Value, schema: &Value) -> Vec<Row> {
    input
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, value)| !value.is_null())
        .map(|(key, value)| Row {
            label: schema["properties"][key]["title"]
                .as_str()
                .map_or_else(|| key.replace(['_', '-'], " "), ToOwned::to_owned),
            value: match value {
                Value::String(text) => text.replace('\0', ""),
                other => serde_json::to_string_pretty(other).unwrap_or_default(),
            },
        })
        .collect()
}

/// Stops the answer until the person decides. The answer stays open and nothing is lost when they step away.
pub async fn ask(desk: &Desk, call_id: &str, tool: &str, ask: Ask) -> laravel::Result<Decision> {
    let live = laravel::resolve::<Live>().await?;
    let (chat_id, answer_id, user_id) = (desk.chat_id, desk.answer_id, desk.user.id);
    let mut wait = live.ask(answer_id, call_id, user_id);
    show(desk, call_id, tool, "asking", Some(&json!({ "ask": ask }))).await?;

    let limit = if desk.unattended { UNATTENDED } else { IN_CHAT };
    let deadline = tokio::time::Instant::now() + limit;
    let cancel = live.started(answer_id);
    let patience = if live.is_watched(chat_id) {
        NOTICE_AFTER
    } else {
        Duration::ZERO
    };
    let decided = tokio::select! {
        decided = &mut wait => Some(decided.unwrap_or(false)),
        () = cancel.cancelled() => Some(false),
        () = tokio::time::sleep(patience) => None,
    };
    let decision = match decided {
        Some(true) => Decision::Allowed,
        Some(false) => Decision::Refused,
        None => {
            tell(desk, call_id, &ask).await?;
            tokio::select! {
                decided = &mut wait => if decided.unwrap_or(false) { Decision::Allowed } else { Decision::Refused },
                () = cancel.cancelled() => Decision::Refused,
                () = tokio::time::sleep_until(deadline) => Decision::Silent,
            }
        }
    };
    notices::done(&reference(answer_id, call_id)).await?;
    if decision == Decision::Allowed {
        show(desk, call_id, tool, "running", None).await?;
    }

    Ok(decision)
}

fn reference(answer_id: i64, call_id: &str) -> String {
    format!("step:{answer_id}:{call_id}")
}

async fn tell(desk: &Desk, call_id: &str, ask: &Ask) -> laravel::Result<()> {
    let (chat_id, answer_id) = (desk.chat_id, desk.answer_id);
    if desk.unattended {
        loops::reveal(chat_id).await?;
    }
    let link = db::query!("SELECT '/c/' || uid || '?at=' || {answer_id} FROM chats WHERE id = {chat_id}")
        .scalar::<String>()
        .await?
        .or_abort(404)?;
    let mut words: Vec<String> = ask
        .rows
        .iter()
        .map(|row| format!("{}: {}", row.label, row.value))
        .collect();
    words.push(format!("{}: {}", lang::get!("Where it goes"), ask.to));
    if ask.destroys {
        words.push(lang::get!("This may change or delete something for good.").to_string());
    }
    if ask.seen_by_all {
        words.push(lang::get!("Everyone in this chat will see what comes back.").to_string());
    }

    notices::tell(Notice {
        workspace_id: desk.seat.workspace_id,
        user_id: desk.user.id,
        kind: Kind::Ask,
        title: &lang::get!("May I? :title", title = ask.title),
        body: &words.join(", "),
        link: &link,
        reference: Some(reference(answer_id, call_id)),
        needs: true,
    })
    .await
}

async fn show(desk: &Desk, call_id: &str, tool: &str, status: &str, detail: Option<&Value>) -> laravel::Result<()> {
    let (chat_id, answer_id) = (desk.chat_id, desk.answer_id);
    let detail = detail.map(ToString::to_string);

    turn::write(async |_| {
        db::query!(
            "INSERT INTO message_steps (message_id, call_id, seq, tool, title, status, detail)
             SELECT {answer_id}, {call_id}, coalesce(max(seq), 0) + 1, {tool}, '', {status}, {detail}
             FROM message_steps WHERE message_id = {answer_id}
             ON CONFLICT (message_id, call_id) DO UPDATE SET status = excluded.status, detail = excluded.detail"
        )
        .insert()
        .await?;

        chats::publish_message(chat_id, answer_id).await
    })
    .await
}

/// The answer is over, so nobody waits for these decisions any more.
pub async fn close(answer_id: i64) -> laravel::Result<()> {
    let (prefix, now) = (format!("step:{answer_id}:"), crate::support::clock::now_ms());

    db::query!(
        "UPDATE notices SET done_at = {now}, read_at = coalesce(read_at, {now})
         WHERE substr(ref, 1, length({prefix})) = {prefix} AND done_at IS NULL"
    )
    .update()
    .await?;

    Ok(())
}
