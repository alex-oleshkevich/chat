use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE subscriptions RENAME COLUMN paddle_id TO outer_id;
ALTER TABLE subscriptions RENAME COLUMN paddle_customer TO outer_customer;
ALTER TABLE payments RENAME COLUMN paddle_id TO outer_id;

ALTER TABLE subscriptions RENAME COLUMN source TO old_source;
ALTER TABLE subscriptions ADD COLUMN source TEXT NOT NULL DEFAULT 'gift';
UPDATE subscriptions SET source = old_source;
ALTER TABLE subscriptions DROP COLUMN old_source;

ALTER TABLE subscriptions ADD COLUMN bought_at INTEGER NOT NULL DEFAULT 0;
UPDATE subscriptions SET bought_at = created_at;
ALTER TABLE payments ADD COLUMN rate_permille INTEGER NOT NULL DEFAULT 1000;

CREATE TABLE former_subscriptions (
  outer_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  replaced INTEGER NOT NULL,
  renews INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL
) STRICT;

ALTER TABLE platform ADD COLUMN rate_permille INTEGER NOT NULL DEFAULT 0;
ALTER TABLE platform ADD COLUMN card_fee_permille INTEGER NOT NULL DEFAULT 24;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
