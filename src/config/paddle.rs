use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Paddle {
    /// Begins with test_ in the sandbox and with live_ for real money.
    #[env("PADDLE_CLIENT_TOKEN", default = "")]
    pub client_token: String,
    #[env("PADDLE_API_KEY", default = "")]
    pub api_key: String,
    #[env("PADDLE_WEBHOOK_SECRET", default = "")]
    pub webhook_secret: String,
}

impl Paddle {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }

    /// A payment nobody hears about would leave a person without the plan, and a plan nobody can end is a trap.
    pub fn takes_payments(&self) -> bool {
        !self.client_token.is_empty() && !self.webhook_secret.is_empty() && !self.api_key.is_empty()
    }

    pub fn api(&self) -> &'static str {
        if self.client_token.starts_with("live_") {
            "https://api.paddle.com"
        } else {
            "https://sandbox-api.paddle.com"
        }
    }
}
