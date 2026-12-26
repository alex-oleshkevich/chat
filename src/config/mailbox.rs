use laravel::config::Section;

/// Letters that people forward to their own address here. Without a domain there are no such addresses.
#[derive(Debug, Clone, Section)]
pub struct Mailbox {
    #[env("MAIL_IN_DOMAIN", default = "")]
    pub domain: String,
    #[env("MAIL_IN_WEBHOOK_SECRET", default = "")]
    pub webhook_secret: String,
    #[env("RESEND_API_KEY", default = "")]
    pub api_key: String,
    #[env("RESEND_API_URL", default = "https://api.resend.com")]
    pub api: String,
}

impl Mailbox {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }

    pub fn is_open(&self) -> bool {
        !self.domain.is_empty() && !self.webhook_secret.is_empty() && !self.api_key.is_empty()
    }

    pub fn address(&self, key: &str) -> String {
        format!("{key}@{}", self.domain)
    }
}
