use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Clerk {
    #[env("CLERK_PUBLISHABLE_KEY", default = "")]
    pub publishable_key: String,
    #[env("CLERK_SECRET_KEY", default = "")]
    pub secret_key: String,
    #[env("CLERK_WEBHOOK_SECRET", default = "")]
    pub webhook_secret: String,
}

impl Clerk {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }

    /// The publishable key is the address of the instance in base64, closed with a dollar sign.
    pub fn frontend(&self) -> Option<String> {
        let encoded = self.publishable_key.rsplit('_').next()?;
        let host = String::from_utf8(STANDARD.decode(encoded).ok()?).ok()?;

        Some(format!("https://{}", host.strip_suffix('$')?))
    }
}
