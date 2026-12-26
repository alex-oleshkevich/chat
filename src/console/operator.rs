use laravel::console::{Console, command};
use laravel::model::update;

use crate::models::User;

/// Give an account access to the operator area, or take it away.
#[command("operator")]
async fn operator(
    /// The account's email address.
    email: String,
    /// Take the access away.
    #[arg(long)]
    revoke: bool,
    console: &mut Console,
) -> laravel::Result<()> {
    let mut user = User::query()
        .filter(User::email.eq(email.trim().to_lowercase()))
        .first_or_fail()
        .await?;

    // Whoever can run this on the server vouches for the address, and mail may not be connected yet.
    let email_verified_at = user.email_verified_at.unwrap_or_else(|| laravel::now().timestamp());
    update!(user {
        is_operator: !revoke,
        email_verified_at
    })
    .await?;
    console.success(if revoke { "Access removed." } else { "Access given." });

    Ok(())
}
