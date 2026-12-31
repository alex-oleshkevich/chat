use laravel::model::{create, update};
use laravel::{db, lang};

use crate::actions::identity::Profile;
use crate::actions::payments;
use crate::models::User;
use crate::support::clock::now_ms;
use crate::support::turn;

pub async fn signup_open() -> laravel::Result<bool> {
    Ok(db::query!("SELECT signup_open FROM platform")
        .scalar::<bool>()
        .await?
        .unwrap_or(false))
}

pub async fn register(profile: &Profile) -> laravel::Result<User> {
    let Profile { clerk_id, email, name } = profile;

    turn::write(async |_| {
        let mut user = create!(User {
            name,
            email,
            clerk_id,
            locale: lang::locale(),
        })
        .await?;

        let (user_id, now) = (user.id, now_ms());
        let workspace_id = db::query!(
            "INSERT INTO workspaces (name, created_at) VALUES ({name}, {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?;

        db::query!(
            "INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ({workspace_id}, {user_id}, 'owner', {now})"
        )
        .insert()
        .await?;

        update!(user { workspace_id }).await?;
        db::query!(
            "UPDATE users SET trial_used = true WHERE id = {user_id}
               AND EXISTS (SELECT 1 FROM closed_emails WHERE hash = sha256(convert_to(lower(users.email), 'UTF8')))"
        )
        .update()
        .await?;

        Ok(user)
    })
    .await
}

/// The person had an account before and closed it.
pub async fn has_used_trial(user_id: i64) -> laravel::Result<bool> {
    let used = db::query!("SELECT trial_used FROM users WHERE id = {user_id}")
        .scalar::<bool>()
        .await?;

    Ok(used.unwrap_or(false))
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
        None => match register(profile).await {
            // Two first requests of one person arrive together, and the other one has made the account.
            Err(error) if db::is_unique_violation(&error) => {
                match User::first_where(User::clerk_id.eq(&profile.clerk_id)).await? {
                    Some(user) => Ok(Some(user)),
                    None => laravel::abort!(
                        409,
                        "{}",
                        lang::get!("This email belongs to another account. Write to support.")
                    ),
                }
            }
            made => made.map(Some),
        },
    }
}

/// Lets a person go. Their work goes the way of the trash bin, and secrets are erased at once.
pub async fn close(mut user: User) -> laravel::Result<()> {
    let user_id = user.id;
    let (now, gone) = (now_ms(), format!("closed-{user_id}@example.invalid"));
    turn::write(async |_| {
        for query in [
            db::query!("UPDATE chats SET deleted_at = {now} WHERE user_id = {user_id} AND deleted_at IS NULL"),
            db::query!("UPDATE files SET deleted_at = {now} WHERE user_id = {user_id} AND deleted_at IS NULL"),
            db::query!("UPDATE artifacts SET deleted_at = {now} WHERE user_id = {user_id} AND deleted_at IS NULL"),
            db::query!("UPDATE loops SET deleted_at = {now} WHERE user_id = {user_id} AND deleted_at IS NULL"),
            db::query!("UPDATE skills SET deleted_at = {now} WHERE user_id = {user_id} AND deleted_at IS NULL"),
            db::query!(
                "UPDATE connections SET deleted_at = {now}, secret_cipher = NULL, shared = false, status = 'login'
                 WHERE user_id = {user_id}"
            ),
            // A new account with this address gets no second trial.
            db::query!(
                "INSERT INTO closed_emails (hash) SELECT sha256(convert_to(lower(email), 'UTF8')) FROM users WHERE id = {user_id}
                 ON CONFLICT DO NOTHING"
            ),
            // The address may later belong to somebody else, who must not get this account with it.
            db::query!("UPDATE users SET computer_closed = true, email = {gone} WHERE id = {user_id}"),
            db::query!("UPDATE members SET disabled_at = {now} WHERE user_id = {user_id} AND disabled_at IS NULL"),
            db::query!("DELETE FROM chat_members WHERE user_id = {user_id}"),
            db::query!("UPDATE subscriptions SET cancel_asked = true WHERE user_id = {user_id}"),
            db::query!("DELETE FROM own_keys WHERE user_id = {user_id}"),
            db::query!("DELETE FROM model_choices WHERE user_id = {user_id}"),
            db::query!("DELETE FROM model_picks WHERE user_id = {user_id}"),
            db::query!("DELETE FROM voice_choices WHERE user_id = {user_id}"),
            db::query!("DELETE FROM memories WHERE user_id = {user_id}"),
            db::query!("UPDATE folders SET memory = '' WHERE user_id = {user_id}"),
            db::query!("DELETE FROM push_subscriptions WHERE user_id = {user_id}"),
            db::query!("DELETE FROM phones WHERE user_id = {user_id}"),
            db::query!("DELETE FROM queued_questions WHERE user_id = {user_id}"),
            db::query!("DELETE FROM drafts WHERE user_id = {user_id}"),
        ] {
            query.statement().await?;
        }
        update!(user { clerk_id: None }).await?;

        Ok(())
    })
    .await?;

    payments::end_abandoned().await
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
