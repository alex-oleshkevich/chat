use std::time::Duration;

use laravel::http::client;
use laravel::{db, lang, str};
use serde_json::Value;

use crate::actions::chats;
use crate::actions::files::{self, Origin};
use crate::actions::notices::{self, Kind, Notice};
use crate::actions::web;
use crate::config::mailbox::Mailbox;
use crate::models::{Seat, User};
use crate::support::clock::now_ms;

const MOST_ATTACHMENTS: usize = 10;
const MOST_BYTES: u64 = 25 * 1024 * 1024;

pub fn new_key() -> String {
    str::random(12).to_lowercase()
}

async fn read(mailbox: &Mailbox, path: &str) -> laravel::Result<Value> {
    Ok(client::get(format!("{}/emails/receiving/{path}", mailbox.api))
        .token(&mailbox.api_key)
        .total_timeout(Duration::from_secs(30))
        .await?
        .ensure_successful()?
        .json()?)
}

/// The owner of the address a letter came to, if the same person sent it.
async fn owner(mailbox: &Mailbox, letter: &Value) -> laravel::Result<Option<User>> {
    let ending = format!("@{}", mailbox.domain.to_lowercase());
    let addresses = ["to", "received_for"]
        .iter()
        .flat_map(|field| letter[field].as_array().into_iter().flatten())
        .filter_map(Value::as_str);
    for address in addresses {
        let Some(key) = sender(address).to_lowercase().strip_suffix(&ending).map(str::to_owned) else {
            continue;
        };
        let user: Option<User> = db::query!("SELECT * FROM users WHERE mail_key = {key} AND blocked_at IS NULL")
            .select_one_as()
            .await?;
        let from = letter["from"].as_str().unwrap_or_default();
        if let Some(user) = user.filter(|user| user.email.eq_ignore_ascii_case(sender(from))) {
            return Ok(Some(user));
        }
    }

    Ok(None)
}

/// `Ann <ann@example.com>` and `ann@example.com` are one address.
fn sender(from: &str) -> &str {
    from.rsplit_once('<')
        .map_or(from, |(_, address)| address.trim_end_matches('>'))
        .trim()
}

// Anybody can write any sender into a letter. Only DMARC ties the signature to the sender, DKIM alone may be of any domain.
fn is_confirmed(letter: &Value) -> bool {
    letter["authentication"]["dmarc"] == "pass"
}

/// Makes a chat out of a forwarded letter. The person asks the first question, so nothing is spent before it.
pub async fn take(id: &str) -> laravel::Result<()> {
    let mailbox = Mailbox::current();
    laravel::abort_unless(id.chars().all(|sign| sign.is_ascii_alphanumeric() || sign == '-'), 422)?;
    let letter = read(&mailbox, id).await?;
    let Some(user) = owner(&mailbox, &letter).await?.filter(|_| is_confirmed(&letter)) else {
        tracing::info!(id, "a letter from a stranger was not taken");
        return Ok(());
    };
    let seat = Seat::of(&user).await?;

    let subject = match letter["subject"].as_str().unwrap_or_default().trim() {
        "" => lang::get!("Letter").to_string(),
        subject => subject.chars().take(200).collect(),
    };
    let text = match letter["text"].as_str().map(str::trim) {
        Some(text) if !text.is_empty() => text.to_owned(),
        _ => web::words(letter["html"].as_str().unwrap_or_default()),
    };

    let (client_id, user_id, workspace_id, now) = (format!("mail:{id}"), user.id, seat.workspace_id, now_ms());
    let uid = str::ulid().to_string().to_lowercase();
    let made = db::query!(
        "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, created_at, updated_at)
         VALUES ({uid}, {workspace_id}, {user_id}, {client_id}, {subject}, {now}, {now})
         ON CONFLICT (user_id, client_id) DO NOTHING RETURNING id"
    )
    .insert_returning_id()
    .await?;
    // The mail service repeats a call that it thinks was lost.
    let Some(chat_id) = made else {
        return Ok(());
    };

    let filled = fill(&mailbox, (&user, &seat), (id, chat_id), &subject, text).await;
    if filled.is_err() {
        // The service calls again after a failure, so the half-made chat must not look taken.
        for uid in db::query!("SELECT uid FROM files WHERE chat_id = {chat_id}")
            .select_as::<String>()
            .await?
        {
            files::erase(&uid).await?;
        }
        db::query!("DELETE FROM chats WHERE id = {chat_id}").delete().await?;
        return filled;
    }

    notices::tell(Notice {
        workspace_id,
        user_id,
        kind: Kind::Ask,
        title: &lang::get!("A letter came: :subject", subject = subject),
        body: &lang::get!("Open it and ask what you need."),
        link: &format!("/c/{uid}"),
        reference: None,
        needs: false,
    })
    .await
}

async fn fill(
    mailbox: &Mailbox,
    (user, seat): (&User, &Seat),
    (id, chat_id): (&str, i64),
    subject: &str,
    text: String,
) -> laravel::Result<()> {
    let mut kept = Vec::new();
    let keep = async |name: &str, bytes: Vec<u8>| {
        // The letter may lie about the type, so the bytes decide.
        let mime = infer::get(&bytes).map(|kind| kind.mime_type());
        let origin = Origin {
            chat_id: Some(chat_id),
            ..Origin::default()
        };

        files::store(user, seat, name, mime, bytes, origin).await
    };
    // The words of a letter were written by somebody else, so they come as a file and not as the person's own words.
    kept.push(keep("letter.txt", text.into_bytes()).await?.uid);
    let listed = read(mailbox, &format!("{id}/attachments")).await?;
    for part in listed["data"].as_array().into_iter().flatten().take(MOST_ATTACHMENTS) {
        let (Some(address), size) = (part["download_url"].as_str(), part["size"].as_u64().unwrap_or(0)) else {
            continue;
        };
        if size > MOST_BYTES {
            continue;
        }
        let bytes = client::get(address)
            .total_timeout(Duration::from_secs(60))
            .await?
            .ensure_successful()?
            .bytes()
            .to_vec();
        let name = part["filename"].as_str().unwrap_or("file");
        match keep(name, bytes).await {
            Ok(file) => kept.push(file.uid),
            Err(error) => tracing::info!(id, %error, "an attachment was left out"),
        }
    }

    let message_id = chats::ask(user.id, chat_id, None, "letter", subject).await?;
    chats::attach(user, chat_id, message_id, &kept).await?;
    chats::set_head(chat_id, message_id).await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_letter_needs_a_confirmed_sender() {
        let with =
            |dkim: &str, dmarc: &str| is_confirmed(&json!({ "authentication": { "dkim": dkim, "dmarc": dmarc } }));

        assert!(with("pass", "pass"));
        assert!(!with("pass", "gray"));
        assert!(!with("pass", "fail"));
        assert!(!with("gray", "gray"));
        assert!(!is_confirmed(&json!({ "authentication": null })));
        assert_eq!(sender("Ann <ann@example.com>"), "ann@example.com");
        assert_eq!(sender("ann@example.com"), "ann@example.com");
    }
}
