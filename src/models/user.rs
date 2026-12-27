use laravel::auth::{Authenticatable, RememberToken};
use laravel::hash::PasswordHash;
use laravel::mail::Address;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: i64,
    pub name: String,
    pub email: String,
    #[serde(skip)]
    pub clerk_id: Option<String>,
    // Always empty: the derive asks for the field, and people sign in through Clerk.
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    #[default]
    pub locale: String,
    /// As the browser or the app told it last.
    pub timezone: Option<String>,
    pub workspace_id: Option<i64>,
    #[serde(skip)]
    pub blocked_at: Option<Timestamp>,
    #[serde(skip)]
    pub own_month_nano: Option<i64>,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl From<&User> for Address {
    fn from(user: &User) -> Self {
        Address::new(&user.email)
            .with_name(&user.name)
            .with_locale(&user.locale)
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
        })
    }
}
