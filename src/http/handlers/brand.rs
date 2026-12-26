use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::brands::Brand;
use crate::models::{Role, Seat, User};

#[laravel::input]
#[validate(authenticated)]
pub struct BrandForm {
    #[validate(regex(r"\A#[0-9a-f]{6}\z"))]
    main: Option<String>,
    #[validate(regex(r"\A#[0-9a-f]{6}\z"))]
    accent: Option<String>,
    #[validate(regex(r"\A#[0-9a-f]{6}\z"))]
    words: Option<String>,
    #[validate(regex(r"\A#[0-9a-f]{6}\z"))]
    background: Option<String>,
    #[validate(one_of(["sans", "serif", "rounded", "mono"]))]
    font: Option<String>,
    #[validate(max_length(1500))]
    voice: Option<String>,
    #[validate(
        max_length(420_000),
        regex(r"\Adata:image/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+\z")
    )]
    logo: Option<String>,
}

pub async fn edit(user: Authenticated<User>) -> laravel::Result<Page> {
    let seat = Seat::of(&user).await?;

    Ok(inertia::render(
        "Settings/Brand",
        props! {
            brand => Brand::of(seat.workspace_id).await?,
            can_edit => seat.role != Role::Member,
        },
    ))
}

pub async fn update(user: Authenticated<User>, Valid(form): Valid<BrandForm>) -> laravel::Result<StatusCode> {
    let seat = Seat::manager(&user).await?;
    Brand {
        main: form.main.unwrap_or_default(),
        accent: form.accent.unwrap_or_default(),
        words: form.words.unwrap_or_default(),
        background: form.background.unwrap_or_default(),
        font: form.font.unwrap_or_default(),
        voice: form.voice.unwrap_or_default(),
        logo: form.logo.unwrap_or_default(),
    }
    .save(seat.workspace_id)
    .await?;

    Ok(StatusCode::NO_CONTENT)
}
