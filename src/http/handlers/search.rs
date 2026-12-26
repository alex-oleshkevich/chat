use laravel::prelude::*;

use crate::actions::chats::{self, Hit};
use crate::models::{Seat, User};

#[laravel::query]
pub struct SearchText {
    #[default]
    q: String,
}

pub async fn index(user: Authenticated<User>, Query(query): Query<SearchText>) -> laravel::Result<Json<Vec<Hit>>> {
    let seat = Seat::of(&user).await?;
    let text: String = query.q.chars().take(200).collect();

    Ok(Json(chats::search(&user, &seat, &text).await?))
}
