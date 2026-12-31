use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE subscriptions RENAME COLUMN paddle_id TO outer_id;
ALTER TABLE subscriptions RENAME COLUMN paddle_customer TO outer_customer;
ALTER TABLE payments RENAME COLUMN paddle_id TO outer_id;

ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_source_check;
ALTER TABLE subscriptions ADD COLUMN bought_at BIGINT NOT NULL DEFAULT 0;
UPDATE subscriptions SET bought_at = created_at;
ALTER TABLE payments ADD COLUMN rate_permille BIGINT NOT NULL DEFAULT 1000;

CREATE TABLE former_subscriptions (
  outer_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  replaced BOOLEAN NOT NULL,
  renews BOOLEAN NOT NULL,
  occurred_at BIGINT NOT NULL
);

ALTER TABLE platform ADD COLUMN rate_permille BIGINT NOT NULL DEFAULT 0;
ALTER TABLE platform ADD COLUMN card_fee_permille BIGINT NOT NULL DEFAULT 24;
"
    )
    .unprepared()
    .await?;

    Ok(())
}
