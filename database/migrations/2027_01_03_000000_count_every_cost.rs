use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
ALTER TABLE subscriptions ADD COLUMN shift_nano INTEGER NOT NULL DEFAULT 0;

ALTER TABLE platform ADD COLUMN vat_permille INTEGER NOT NULL DEFAULT 200;
ALTER TABLE platform ADD COLUMN disk_gb_nano INTEGER NOT NULL DEFAULT 80000000;
-- 8 processors, 8 GB of memory and a full disk of a Sprite, all busy: https://fly.io/pricing, December 2026.
ALTER TABLE platform ADD COLUMN computer_hour_nano INTEGER NOT NULL DEFAULT 550000000;
INSERT INTO markups (kind, permille) VALUES ('computer', 2000);

CREATE TABLE monthly_bills (
  month_start INTEGER PRIMARY KEY,
  bills TEXT NOT NULL
) STRICT;

DROP VIEW spending;
CREATE VIEW spending AS
SELECT id, workspace_id, user_id, created_at, funding, kind, nano, nano * markup_permille / 1000 AS charged_nano,
  nano * (1000 + CASE kind WHEN 'computer' THEN 0 ELSE (SELECT model_fee_permille FROM platform) END) / 1000 AS paid_nano
FROM (
  SELECT id, workspace_id, user_id, created_at, funding, kind, markup_permille,
    CASE status WHEN 'settled' THEN cost_nano WHEN 'void' THEN 0 ELSE hold_nano END AS nano
  FROM usage_calls
);
"
    )
    .unprepared()
    .await?;

    Ok(())
}
