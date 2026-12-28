use laravel::prelude::*;

use crate::actions::chats::{self, Hit, Mark};
use crate::actions::meanings::{self, Find, Shelf};
use crate::models::{Seat, User};

/// One chat or file often takes several of the best places, and it is shown once.
const MOST_PLACES: usize = 24;
const MOST_SHOWN: usize = 8;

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
    let mut finds: Vec<Find> = Vec::new();
    for (_, find) in meanings::find(user.id, &shelf, &text, MOST_PLACES).await? {
        if !finds.iter().any(|known| known.is_beside(&find)) {
            finds.push(find);
        }
    }
    finds.truncate(MOST_SHOWN);

    Ok(Json(finds))
}

/// The questions of one chat, or the places where the words are.
pub async fn inside(
    user: Authenticated<User>,
    Params(uid): Params<String>,
    Query(query): Query<SearchText>,
) -> laravel::Result<Json<Vec<Mark>>> {
    let seat = Seat::of(&user).await?;
    let chat = chats::find(&user, &seat, &uid).await?;
    let text: String = query.q.chars().take(200).collect();
    let marks = if text.trim().is_empty() {
        chats::questions(&chat).await?
    } else {
        chats::find_in(&chat, &text).await?
    };

    Ok(Json(marks))
}
