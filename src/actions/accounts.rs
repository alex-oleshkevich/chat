use laravel::model::{create, update};
use laravel::{db, lang};

use crate::actions::identity::Profile;
use crate::models::User;
use crate::support::clock::now_ms;

pub async fn signup_open() -> laravel::Result<bool> {
    Ok(db::query!("SELECT signup_open FROM platform")
        .scalar::<bool>()
        .await?
        .unwrap_or(false))
}

pub async fn register(profile: &Profile) -> laravel::Result<User> {
    let Profile { clerk_id, email, name } = profile;

    db::transaction(async |_| {
        let mut user = create!(User {
            name,
            email,
            clerk_id,
            locale: lang::locale(),
        })
        .await?;

        let (user_id, now) = (user.id, now_ms());
        let workspace_id = db::query!(
            "INSERT INTO workspaces (name, month_limit_nano, created_at)
             SELECT {name}, new_workspace_limit_nano, {now} FROM platform RETURNING id"
        )
        .insert_returning_id()
        .await?;

        db::query!(
            "INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ({workspace_id}, {user_id}, 'owner', {now})"
        )
        .insert()
        .await?;

        update!(user { workspace_id }).await?;

        Ok(user)
    })
    .await
}

/// The account of this person. A new one is made only while signing up is open.
pub async fn of(profile: &Profile) -> laravel::Result<Option<User>> {
    let known = match User::first_where(User::clerk_id.eq(&profile.clerk_id)).await? {
        Some(user) => Some(user),
        None => User::first_where(User::email.eq(&profile.email) & User::clerk_id.is_null()).await?,
    };

    match known {
        Some(mut user) => {
            keep(&mut user, profile).await?;

            Ok(Some(user))
        }
        None if !signup_open().await? => Ok(None),
        None => {
            if User::first_where(User::email.eq(&profile.email)).await?.is_some() {
                laravel::abort!(
                    409,
                    "{}",
                    lang::get!("This email belongs to another account. Write to support.")
                );
            }

            Ok(Some(register(profile).await?))
        }
    }
}

pub async fn keep(user: &mut User, profile: &Profile) -> laravel::Result<()> {
    let taken = User::first_where(User::email.eq(&profile.email) & User::id.ne(user.id))
        .await?
        .is_some();
    let email = if taken {
        user.email.clone()
    } else {
        profile.email.clone()
    };

    update!(user {
        clerk_id: &profile.clerk_id,
        email
    })
    .await?;

    Ok(())
}
