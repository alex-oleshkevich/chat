//! What a person does must not read the rows of everybody else.

use app::actions::chats::{self, Shelf};
use app::actions::{catalog, charges, meanings};
use app::models::{ProviderKind, Seat, User};
use laravel::db;
use laravel::testing::prelude::*;

use crate::support::{add_model, connect_model, person, settled, start_chat};

const MANY: i64 = 1000;

/// The chats, the messages and the bills of somebody who has a lot of them.
async fn fill(user: &User) -> laravel::Result<()> {
    let (user_id, workspace_id) = (user.id, Seat::of(user).await?.workspace_id);
    for query in [
        db::query!(
            "INSERT INTO chats (uid, workspace_id, user_id, client_id, title, created_at, updated_at)
             SELECT 'far-' || n, {workspace_id}, {user_id}, 'far-' || n, 'Common words', 1, 1 FROM generate_series(1, {MANY}::bigint) n"
        ),
        db::query!(
            "INSERT INTO messages (chat_id, role, content, status, created_at, understood)
             SELECT id, 'user', 'Common words', 'done', 1, true FROM chats WHERE user_id = {user_id}"
        ),
        db::query!(
            "INSERT INTO message_search (message_id, tsv)
             SELECT m.id, to_tsvector('words', m.content) FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.user_id = {user_id}"
        ),
        db::query!(
            "INSERT INTO meanings (message_id, part, model, vector)
             SELECT m.id, 0, 'meaner', decode('00', 'hex') FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.user_id = {user_id}"
        ),
        db::query!(
            "INSERT INTO usage_calls (workspace_id, user_id, origin, funding, kind, provider_kind, provider_name, model_slug, model_name,
               status, hold_nano, cost_nano, cost_source, created_at)
             SELECT workspace_id, user_id, 'tool', 'platform_key', 'image', 'openrouter', 'Far', 'far-model', 'Far', 'settled', 1, 1, 'provider', 1
             FROM chats WHERE user_id = {user_id}"
        ),
        db::query!(
            "INSERT INTO usage_entries (call_id, seq, meter, quantity, amount_nano, created_at)
             SELECT id, 1, 'images', 1, 1, 1 FROM usage_calls WHERE user_id = {user_id}"
        ),
    ] {
        query.insert().await?;
    }

    Ok(())
}

async fn rows_read() -> laravel::Result<i64> {
    let rows =
        db::query!("SELECT sum(seq_tup_read + coalesce(idx_tup_fetch, 0))::bigint FROM pg_stat_xact_user_tables")
            .scalar::<i64>()
            .await?;

    Ok(rows.unwrap_or(0))
}

#[laravel::test]
async fn nobody_waits_for_the_rows_of_others(app: Application) -> laravel::Result<()> {
    let (ann, bob) = (person("ann@example.com").await, person("bob@example.com").await);
    connect_model().await;
    add_model("meaner", "embedding").await;
    add_model("painter", "image").await;
    let uid = start_chat(&app, &ann, "Common words of Ann").await;
    settled(&app, &ann, &uid).await;
    fill(&bob).await?;
    // The tables are too small for the planner to prefer an index by itself.
    db::query!("ANALYZE chats, messages, message_search, meanings, usage_calls, usage_entries")
        .statement()
        .await?;
    db::query!("SET LOCAL enable_seqscan = off").statement().await?;
    let seat = Seat::of(&ann).await?;
    let provider_id = db::query!("SELECT id FROM providers LIMIT 1")
        .scalar::<i64>()
        .await?
        .unwrap();

    let start = rows_read().await?;
    assert_eq!(chats::list(&ann, &seat, Shelf::Open).await?.len(), 1);
    let listed = rows_read().await?;
    assert_eq!(chats::search(&ann, &seat, "common").await?.len(), 1);
    let searched = rows_read().await?;
    meanings::understand().await?;
    let understood = rows_read().await?;
    charges::release_abandoned().await?;
    let released = rows_read().await?;
    catalog::refresh(provider_id, ProviderKind::Openrouter, &[], 2).await?;
    let priced = rows_read().await?;

    let read = [
        ("the list", listed - start),
        ("the search", searched - listed),
        ("the search by meaning", understood - searched),
        ("abandoned calls", released - understood),
        ("prices by receipts", priced - released),
    ];
    assert!(read.iter().all(|(_, rows)| *rows < MANY), "{read:?}");
    Ok(())
}
