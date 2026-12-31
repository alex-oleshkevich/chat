use laravel::db;

use crate::support::clock::{DAY_MS, now_ms};

const ERROR_CHARS: usize = 200;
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
    let (error, place, now, old) = (without_quotes(error), place(stack), now_ms(), now_ms() - KEEP_MS);

    db::transaction(async |_| {
        db::query!("DELETE FROM crashes WHERE last_at < {old}").delete().await?;
        db::query!(
            "INSERT INTO crashes (page, error, place, last_at)
             SELECT {page}, {error}, {place}, {now} WHERE (SELECT count(*) FROM crashes) < {MOST}
               OR EXISTS (SELECT 1 FROM crashes WHERE page = {page} AND error = {error} AND place = {place})
             ON CONFLICT (page, error, place) DO UPDATE SET times = times + 1, last_at = excluded.last_at"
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

/// A browser repeats in double quotes the text it could not read, and that may be a piece of a chat.
fn without_quotes(error: &str) -> String {
    let line = error.lines().next().unwrap_or_default();
    let kept = match (line.find('"'), line.rfind('"')) {
        (Some(first), Some(last)) => format!("{}…{}", &line[..first], &line[last + 1..]),
        _ => line.to_owned(),
    };

    kept.chars().take(ERROR_CHARS).collect()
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

            Some(address[..end].chars().take(120).collect())
        })
        .next()
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_crash_tells_the_place_and_no_words_of_a_chat() {
        assert_eq!(
            without_quotes("Unexpected token 'M', \"My secret\" is not valid JSON\nmore"),
            "Unexpected token 'M', … is not valid JSON"
        );
        assert_eq!(
            place("TypeError: x\n    at ue (https://chat.test/build/assets/Show-B2_k.js:12:3456)\n    at b"),
            "Show-B2_k.js:12:3456"
        );
        assert_eq!(place("Yt@https://chat.test/build/assets/app-1.js:1:2"), "app-1.js:1:2");
        assert_eq!(place(""), "");
    }
}
