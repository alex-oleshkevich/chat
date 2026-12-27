use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(tx, "UPDATE platform SET own_keys_open = 0").update().await?;

    Ok(())
}
