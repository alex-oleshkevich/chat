use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Platform {
    #[env("REQUIRE_VERIFIED_EMAIL", default = true)]
    pub require_verified_email: bool,
}
