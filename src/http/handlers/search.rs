use laravel::prelude::*;

use crate::actions::chats::{self, Hit};
use crate::actions::meanings::{self, Find, Shelf};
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

pub async fn meaning(user: Authenticated<User>, Query(query): Query<SearchText>) -> laravel::Result<Json<Vec<Find>>> {
    let seat = Seat::of(&user).await?;
    let text: String = query.q.chars().take(400).collect();
    let shelf = Shelf::Everything {
        workspace_id: seat.workspace_id,
    };
    let finds = meanings::find(user.id, &shelf, &text, 8).await?;

    Ok(Json(finds.into_iter().map(|(_, find)| find).collect()))
}
