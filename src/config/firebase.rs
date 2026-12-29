use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use laravel::config::Section;
use serde::Deserialize;

#[derive(Debug, Clone, Section)]
pub struct Firebase {
    /// The key file of the service account in base64. Without it phones get no notices.
    #[env("FIREBASE_SERVICE_ACCOUNT", default = "")]
    pub service_account: String,
}

#[derive(Deserialize)]
pub struct ServiceAccount {
    pub project_id: String,
    pub client_email: String,
    pub private_key: String,
}

impl Firebase {
    pub fn account() -> laravel::Result<Option<ServiceAccount>> {
        let config = laravel::config();
        let sealed = &config.section::<Self>().service_account;
        if sealed.is_empty() {
            return Ok(None);
        }

        Ok(Some(serde_json::from_slice(&STANDARD.decode(sealed)?)?))
    }
}
