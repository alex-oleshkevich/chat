use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("users", |table| {
            table.id();
            table.string("name");
            table.string("email").unique();
            table.timestamp("email_verified_at").nullable();
            table.string("password");
            table.string("locale").default("en");
            table.big_integer("workspace_id").nullable();
            table.boolean("is_operator").default(false);
            table.timestamp("blocked_at").nullable();
            table.remember_token();
            table.timestamps();
        })
        .await
}
