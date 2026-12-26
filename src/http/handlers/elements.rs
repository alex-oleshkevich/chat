use laravel::prelude::*;
use laravel::task;
use serde_json::{Value, json};

use crate::actions::artifacts;
use crate::actions::charges::Work;
use crate::actions::pages;
use crate::models::{Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct Wish {
    #[validate(required, max_length(2_000_000))]
    html: String,
    #[validate(required, max_length(1000))]
    wish: String,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(uid): Params<String>,
    Valid(form): Valid<Wish>,
) -> laravel::Result<Json<Value>> {
    let seat = Seat::of(&user).await?;
    laravel::abort_unless(artifacts::find(&user, &seat, &uid, None).await?.mine, 403)?;
    // Paid work runs to its end even when the browser leaves.
    let html = task::spawn(async move {
        let work = Work {
            user: &user,
            seat: &seat,
            chat_id: None,
            message_id: None,
            origin: "page",
            kind: "text",
        };

        pages::change_element(&work, &form.html, &form.wish).await
    })
    .await??;

    Ok(Json(json!({ "html": html })))
}
