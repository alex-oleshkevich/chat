use laravel::container::Inject;
use laravel::prelude::*;

use crate::actions::chats;
use crate::models::{Seat, User};
use crate::support::live::Live;

#[laravel::input]
#[validate(authenticated)]
pub struct Attention {
    /// The name this page gave itself when it opened the events of the chat.
    #[validate(required, max_length(64))]
    tab: String,
    away: bool,
}

/// While the chat is on a screen, nothing else has to call the person to it.
pub async fn update(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    live: Inject<Live>,
    Valid(form): Valid<Attention>,
) -> laravel::Result<StatusCode> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    live.turn(chat.id, user.id, &form.tab, form.away);

    Ok(StatusCode::NO_CONTENT)
}
