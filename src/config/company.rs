use laravel::config::Section;

/// Who runs the service. The legal pages open only when all of it is known.
#[derive(Debug, Clone, Section)]
pub struct Company {
    #[env("COMPANY_NAME", default = "")]
    pub name: String,
    #[env("COMPANY_ADDRESS", default = "")]
    pub address: String,
    #[env("COMPANY_EMAIL", default = "")]
    pub email: String,
}

impl Company {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }

    pub fn is_known(&self) -> bool {
        !self.name.is_empty() && !self.address.is_empty() && !self.email.is_empty()
    }
}
