use laravel::db;

use crate::support::clock::{DAY_MS, now_ms};

const NAME_CHARS: usize = 40;
/// Anyone signed in can send them, so the table must not grow without end.
const MOST: i64 = 500;
const KEEP_MS: i64 = 30 * DAY_MS;
const FRESH_MS: i64 = 3 * DAY_MS;

#[derive(db::FromRow)]
pub struct Crash {
    pub page: String,
    pub error: String,
    pub place: String,
    pub times: i64,
    pub last_at: i64,
}

/// Writes down that a page broke, without who saw it or in which chat.
pub async fn note(page: &str, error: &str, stack: &str) -> laravel::Result<()> {
    let page: String = page
        .chars()
        .filter(|sign| sign.is_ascii_alphanumeric() || *sign == '/')
        .collect();
    let (error, place, now, old) = (kind(error), place(stack), now_ms(), now_ms() - KEEP_MS);

    db::transaction(async |_| {
        db::query!("DELETE FROM crashes WHERE last_at < {old}").delete().await?;
        db::query!(
            "INSERT INTO crashes (page, error, place, last_at)
             SELECT {page}, {error}, {place}, {now} WHERE (SELECT count(*) FROM crashes) < {MOST}
               OR EXISTS (SELECT 1 FROM crashes WHERE page = {page} AND error = {error} AND place = {place})
             ON CONFLICT (page, error, place) DO UPDATE SET times = crashes.times + 1, last_at = excluded.last_at"
        )
        .insert()
        .await?;

        Ok(())
    })
    .await
}

pub async fn fresh() -> laravel::Result<Vec<Crash>> {
    let since = now_ms() - FRESH_MS;

    db::query!(
        "SELECT page, error, place, times, last_at FROM crashes WHERE last_at >= {since} ORDER BY times DESC, last_at DESC LIMIT 5"
    )
    .select_as()
    .await
}

/// Only the kind of the error and the number React gives it. The rest of a message may repeat a piece of a chat.
fn kind(error: &str) -> String {
    let name = error.split(':').next().unwrap_or_default();
    let known =
        name.len() <= NAME_CHARS && name.ends_with("Error") && name.bytes().all(|sign| sign.is_ascii_alphabetic());
    let mut kind = if known { name } else { "Error" }.to_owned();
    if let Some((_, rest)) = error.split_once("Minified React error #") {
        let number: String = rest.chars().take_while(char::is_ascii_digit).take(4).collect();
        kind.push_str(&format!(" (React {number})"));
    }

    kind
}

/// The first file of ours in the stack, like `Show-B2xk.js:12:3456`. Its name also tells the version of the site.
fn place(stack: &str) -> String {
    stack
        .lines()
        .filter_map(|line| {
            let address = line.rsplit_once("/assets/")?.1;
            let end = address
                .find(|sign: char| !(sign.is_ascii_alphanumeric() || "._-:".contains(sign)))
                .unwrap_or(address.len());

            let (file, at) = address[..end].split_once(".js:")?;
            let is_ours = file.len() <= 100 && at.bytes().all(|sign| sign.is_ascii_digit() || sign == b':');

            is_ours.then(|| format!("{file}.js:{at}"))
        })
        .next()
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_crash_tells_the_place_and_no_words_of_a_chat() {
        for (error, told) in [
            (
                "SyntaxError: Unexpected token 'h', \"hello\nMy s\"... is not valid JSON",
                "SyntaxError",
            ),
            (
                "TypeError: Cannot create property 'card' on string 'My secret'",
                "TypeError",
            ),
            ("My secret", "Error"),
            (
                "Error: Minified React error #418; visit https://react.dev/errors/418?args[]=secret",
                "Error (React 418)",
            ),
        ] {
            assert_eq!(kind(error), told);
        }
        assert_eq!(
            place("TypeError: x\n    at ue (https://chat.test/build/assets/Show-B2_k.js:12:3456)\n    at b"),
            "Show-B2_k.js:12:3456"
        );
        assert_eq!(place("Yt@https://chat.test/build/assets/app-1.js:1:2"), "app-1.js:1:2");
        assert_eq!(place(""), "");
    }
}
