use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Bepaid {
    #[env("BEPAID_SHOP_ID", default = "")]
    pub shop_id: String,
    #[env("BEPAID_SECRET_KEY", default = "")]
    pub secret_key: String,
    /// The public key of the shop, one line. The letters of bePaid are checked with it.
    #[env("BEPAID_PUBLIC_KEY", default = "")]
    pub public_key: String,
    /// Payments with test cards only.
    #[env("BEPAID_TEST", default = true)]
    pub test: bool,
}

impl Bepaid {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }

    /// A payment nobody hears about would leave a person without the plan, so the key of the letters is needed too.
    pub fn is_connected(&self) -> bool {
        !self.shop_id.is_empty() && !self.secret_key.is_empty() && !self.public_key.is_empty()
    }
}
