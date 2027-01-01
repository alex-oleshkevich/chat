use laravel::db::{self, Transaction};

use crate::actions::payments::Gateway;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "ALTER TABLE plans RENAME COLUMN price_cents TO paddle_cents;
         ALTER TABLE plans ADD COLUMN bepaid_cents BIGINT NOT NULL DEFAULT 0;"
    )
    .unprepared()
    .await?;

    // The seeded prices are dollars until an admin saves bePaid prices with a rate.
    if Gateway::current() == Gateway::Bepaid {
        db::query!(
            tx,
            "UPDATE plans SET bepaid_cents = paddle_cents, paddle_cents = 0
             WHERE EXISTS (SELECT 1 FROM platform WHERE rate_permille > 0)"
        )
        .update()
        .await?;
    }

    Ok(())
}
