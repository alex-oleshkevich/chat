use laravel::config::Section;

use crate::actions::payments::Gateway;

#[derive(Debug, Clone, Section)]
pub struct Payments {
    /// Who takes the money for new plans in this installation: paddle or bepaid.
    #[env("PAYMENTS", default = Gateway::Paddle)]
    pub gateway: Gateway,
}
