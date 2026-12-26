use laravel::console::{Console, command};

use crate::actions::admins;

/// Give a person access to the admin area, or reset it. Prints a link where they choose a password.
#[command("admin")]
async fn admin(
    /// The person's email address.
    email: String,
    /// The person's name.
    #[arg(long, default_value = "Admin")]
    name: String,
    console: &mut Console,
) -> laravel::Result<()> {
    let link = admins::invite(&email, &name).await?;
    console.success("Open this link to choose a password. It works once, for 3 days.");
    console.line(link);

    Ok(())
}
