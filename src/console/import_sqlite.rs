use std::path::Path;

use laravel::Error;
use laravel::console::{Console, command};
use laravel::db::{AssertSqlSafe, Transaction};
use tokio::process::Command;

use crate::support::turn;

// Only these names enter SQL. Parents precede children, except the three tables inserted together.
const TABLES: &str = "
    users platform workspaces members invitations admins providers provider_counts ai_models
    model_roles model_choices model_picks voice_choices folders chats messages comparisons
    chat_events chat_members chat_links chat_invites files message_files folder_files message_steps
    sources summaries meanings artifacts artifact_versions artifact_comments usage_calls usage_entries
    videos speeches skills skill_versions message_skills skill_links skill_people loops loop_runs notices
    push_subscriptions phones connections connection_tools connection_calls connector_clients screens
    plans subscriptions payments extras plan_notes own_keys markups monthly_bills computer_runs memories
    brands queued_questions drafts researches research_findings offers model_trials";

/// Restore the last SQLite backup into the migrated Postgres database.
#[command("import:sqlite")]
async fn import_sqlite(
    /// Allow a populated target. Conflicting records still abort the import.
    #[arg(long)]
    force: bool,
    console: &mut Console,
) -> laravel::Result<()> {
    let path = std::env::var("SQLITE_BACKUP").map_err(|_| Error::msg("Set SQLITE_BACKUP to the SQLite backup path"))?;
    let path = tokio::fs::canonicalize(path).await?;
    if !path.is_file() {
        return Err(Error::msg("SQLITE_BACKUP must be a regular file"));
    }

    let counts = turn::write(async |tx| {
        let tables = TABLES.split_whitespace().collect::<Vec<_>>().join(", ");
        tx.query(AssertSqlSafe(format!(
            "LOCK TABLE {tables} IN SHARE ROW EXCLUSIVE MODE"
        )))
        .statement()
        .await?;
        let users = tx.query("SELECT count(*) FROM users").scalar::<i64>().await?.unwrap();
        if users != 0 && !force {
            return Err(Error::msg(
                "Postgres already has users. Back it up before using --force",
            ));
        }

        let metadata = sqlite(
            &path,
            "SELECT count(*) AS migrations,
                    coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'queued_questions'), 0) AS last_id
             FROM migrations",
        )
        .await?;
        let metadata: Vec<Backup> = serde_json::from_str(&metadata)?;
        let [backup] = metadata.as_slice() else {
            return Err(Error::msg("Missing SQLite metadata"));
        };
        if backup.migrations != 47 {
            return Err(Error::msg("Expected the 47-migration SQLite schema"));
        }
        for table in TABLES.split_whitespace() {
            stage(tx, &path, table).await?;
        }
        prepare(tx, users).await?;

        let mut counts = Vec::new();
        for table in TABLES.split_whitespace() {
            match table {
                // Both directions of each foreign key must exist at the end of the same statement.
                "chats" => {
                    tx.query(
                        "WITH added_chats AS (
                            INSERT INTO chats SELECT * FROM old_chats EXCEPT SELECT * FROM chats
                         ), added_messages AS (
                            INSERT INTO messages SELECT * FROM old_messages EXCEPT SELECT * FROM messages
                         )
                         INSERT INTO comparisons SELECT * FROM old_comparisons EXCEPT SELECT * FROM comparisons",
                    )
                    .statement()
                    .await?;
                }
                "messages" | "comparisons" => {}
                _ => {
                    // EXCEPT skips identical rows. A different row with the same key must fail.
                    tx.query(AssertSqlSafe(format!(
                        "INSERT INTO {table} SELECT * FROM old_{table} EXCEPT SELECT * FROM {table}"
                    )))
                    .statement()
                    .await?;
                }
            }
            let count = tx
                .query(AssertSqlSafe(format!(
                    "SELECT count(*) FROM old_{table}
                     HAVING count(*) = (SELECT count(*) FROM
                        (SELECT * FROM old_{table} INTERSECT SELECT * FROM {table}) restored)"
                )))
                .scalar::<i64>()
                .await?
                .ok_or_else(|| Error::msg(format!("Incomplete restore of {table}")))?;
            counts.push((table, count));
        }

        let indexed = tx
            .query(
                "INSERT INTO message_search (message_id, tsv)
                 SELECT id, to_tsvector('words', translate(left(content, 200000), '@./-_', '     '))
                 FROM old_messages ON CONFLICT (message_id) DO UPDATE SET tsv = excluded.tsv",
            )
            .statement()
            .await?;
        counts.push(("message_search", indexed.rows_affected() as i64));
        restart_ids(tx, backup.last_id).await?;
        Ok(counts)
    })
    .await?;

    for (table, count) in counts {
        console.line(format!("{table}: {count} restored or already present"));
    }
    Ok(())
}

#[derive(serde::Deserialize)]
struct Backup {
    migrations: i64,
    last_id: i64,
}

async fn sqlite(path: &Path, sql: &str) -> laravel::Result<String> {
    let output = Command::new("sqlite3")
        .args(["-readonly", "-bail", "-init", "/dev/null", "-json"])
        .arg(path)
        .arg(sql)
        .output()
        .await?;
    if !output.status.success() {
        return Err(Error::msg(format!("SQLite failed to read the backup for {sql}")));
    }
    let json = String::from_utf8(output.stdout)?;
    Ok(if json.trim().is_empty() { "[]".into() } else { json })
}

async fn stage(tx: &mut Transaction<'_>, path: &Path, table: &str) -> laravel::Result<()> {
    // Extra aliases are ignored by the four-migration schema, which still has the Paddle names.
    let fields = match table {
        "users" => "*, 0 AS trial_used",
        "platform" => "*, 0 AS rate_permille, 24 AS card_fee_permille",
        "chats" => "*, 0 AS imported_bytes",
        "messages" | "files" => "*, 0 AS taken",
        "meanings" => r"id, message_id, file_id, part, model, '\x' || hex(vector) AS vector",
        "loop_runs" => "*, NULL AS cut_message_id",
        "subscriptions" => "*, paddle_id AS outer_id, paddle_customer AS outer_customer, created_at AS bought_at",
        "payments" => "*, paddle_id AS outer_id, 1000 AS rate_permille",
        _ => "*",
    };
    let json = sqlite(path, &format!("SELECT {fields} FROM {table}")).await?;
    // Postgres reads 0/1 as booleans, ISO timestamps as timestamptz and hex as bytea.
    tx.query(AssertSqlSafe(format!(
        "CREATE TEMP TABLE old_{table} ON COMMIT DROP AS
         SELECT * FROM json_populate_recordset(NULL::{table}, $1::text::json)"
    )))
    .bind(json)
    .statement()
    .await?;
    Ok(())
}

async fn prepare(tx: &mut Transaction<'_>, users: i64) -> laravel::Result<()> {
    let valid = tx
        .query(
            "SELECT EXISTS (SELECT FROM old_users) AND EXISTS (SELECT FROM old_chats)
             AND EXISTS (SELECT FROM old_messages) AND EXISTS (SELECT FROM old_platform)",
        )
        .scalar::<bool>()
        .await?;
    if valid != Some(true) {
        return Err(Error::msg("Incomplete SQLite backup"));
    }

    if users > 1 || tx.query("SELECT EXISTS (SELECT FROM chats)").scalar::<bool>().await? == Some(true) {
        return Ok(());
    }
    if users == 1 {
        // A sign-in after the cutover created a new owner and workspace. Never reuse that session for an old ID.
        let signup = tx
            .query(
                "SELECT (SELECT count(*) FROM members) = 1 AND (SELECT count(*) FROM workspaces) = 1
                 AND EXISTS (SELECT FROM users u JOIN old_users o ON o.clerk_id = u.clerk_id AND o.email = u.email
                             JOIN members m ON m.user_id = u.id AND m.workspace_id = u.workspace_id
                             WHERE m.role = 'owner' AND m.disabled_at IS NULL AND u.blocked_at IS NULL
                               AND NOT u.trial_used AND NOT u.computer_closed AND u.computer_name IS NULL)",
            )
            .scalar::<bool>()
            .await?;
        if signup != Some(true) {
            return Err(Error::msg(
                "The existing account is not a matching empty sign-up. Use a fresh target",
            ));
        }
        // References without a cascade reject the delete themselves.
        for table in [
            "model_choices",
            "model_picks",
            "voice_choices",
            "push_subscriptions",
            "phones",
            "computer_runs",
            "memories",
            "brands",
            "drafts",
        ] {
            if tx
                .query(AssertSqlSafe(format!("SELECT EXISTS (SELECT FROM {table})")))
                .scalar::<bool>()
                .await?
                == Some(true)
            {
                return Err(Error::msg(format!("Existing {table} data. Use a fresh target")));
            }
        }
        tx.query("DELETE FROM sessions; DELETE FROM members; DELETE FROM workspaces; DELETE FROM users")
            .unprepared()
            .await?;
    }
    // Replace the migration seeds only on the first restore, keeping any new plan IDs.
    tx.query(
        "DELETE FROM platform WHERE id = 1;
         DELETE FROM plans WHERE id BETWEEN 1 AND 4 AND id IN (SELECT id FROM old_plans);
         DELETE FROM markups WHERE kind IN (SELECT kind FROM old_markups)",
    )
    .unprepared()
    .await?;
    Ok(())
}

async fn restart_ids(tx: &mut Transaction<'_>, last_queued: i64) -> laravel::Result<()> {
    // Unlike setval, RESTART rolls back with the rows if a later statement fails.
    let ids = tx
        .query(
            "SELECT table_name::text FROM information_schema.columns
             WHERE table_schema = current_schema() AND column_name = 'id' AND is_identity = 'YES'",
        )
        .select()
        .await?;
    for row in ids {
        let table: String = row.try_get("table_name")?;
        if TABLES.split_whitespace().any(|name| name == table) {
            let last = if table == "queued_questions" { last_queued } else { 0 };
            let next = tx
                .query(AssertSqlSafe(format!(
                    "SELECT greatest(max(id), $1::bigint,
                        pg_sequence_last_value(pg_get_serial_sequence('{table}', 'id')::regclass)) + 1
                     FROM {table}"
                )))
                .bind(last)
                .scalar::<i64>()
                .await?
                .unwrap();
            tx.query(AssertSqlSafe(format!(
                "ALTER TABLE {table} ALTER COLUMN id RESTART WITH {next}"
            )))
            .statement()
            .await?;
        }
    }
    Ok(())
}
