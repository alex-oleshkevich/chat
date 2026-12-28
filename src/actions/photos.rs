use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::{FilterType, sample_bilinear};
use image::{DynamicImage, ImageFormat, Rgba};
use laravel::lang;
use laravel::prelude::Enum;
use tokio::task::spawn_blocking;

use crate::actions::charges::Work;
use crate::actions::choices;
use crate::actions::files::{self, StoredFile, UNPACKING};
use crate::actions::media::{self, Picture};
use crate::models::Job;

const SHOWN_SIDE: u32 = 1600;
const PAINT: [u8; 3] = [43, 89, 245];
// Neighbours of the painted place change little by little, so no seam is seen.
const SOFT_EDGE: f32 = 3.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Change {
    Words,
    Erase,
    Background,
}

/// A place a person painted over on a picture.
pub struct Place {
    original: Vec<u8>,
    mask: DynamicImage,
    /// The picture with the place painted blue, for the model.
    pub shown: Vec<u8>,
}

impl Place {
    async fn new(original: Vec<u8>, painted: Vec<u8>) -> laravel::Result<Self> {
        let _room = UNPACKING.acquire().await?;

        spawn_blocking(move || {
            let mask = files::unpack(&painted)?.grayscale();
            if mask.to_luma8().pixels().all(|pixel| pixel.0[0] < 128) {
                return None;
            }
            let mut shown = files::unpack(&original)?.thumbnail(SHOWN_SIDE, SHOWN_SIDE).to_rgb8();
            let small = mask
                .resize_exact(shown.width(), shown.height(), FilterType::Triangle)
                .to_luma8();
            for (pixel, over) in shown.pixels_mut().zip(small.pixels()) {
                if over.0[0] > 127 {
                    *pixel = image::Rgb(PAINT);
                }
            }
            let mut packed = Cursor::new(Vec::new());
            shown
                .write_with_encoder(JpegEncoder::new_with_quality(&mut packed, 85))
                .ok()?;

            Some(Self {
                original,
                mask: mask.fast_blur(SOFT_EDGE),
                shown: packed.into_inner(),
            })
        })
        .await?
        .ok_or_else(|| laravel::abort_with(422, lang::get!("Paint over the place first.")))
    }

    /// Takes only the painted place from the answer of the model.
    pub async fn put_back(self, drawn: Vec<u8>) -> laravel::Result<Vec<u8>> {
        let _room = UNPACKING.acquire().await?;

        spawn_blocking(move || self.join(&drawn))
            .await?
            .ok_or_else(|| laravel::abort_with(422, lang::get!("The model returned nothing.")))
    }

    fn join(&self, drawn: &[u8]) -> Option<Vec<u8>> {
        let clear = image::guess_format(&self.original).is_ok_and(|format| format != ImageFormat::Jpeg);
        let mut picture = files::unpack(&self.original)?.to_rgba8();
        let drawn = files::unpack(drawn)?.to_rgba8();
        let mask = self.mask.to_luma8();
        let (width, height) = (picture.width() as f32, picture.height() as f32);
        // The model may answer with other proportions, then the middle of its picture is taken.
        let wider = (drawn.width() as f32 / drawn.height() as f32) / (width / height);
        let (share_x, share_y) = ((1.0 / wider).min(1.0), wider.min(1.0));
        for (x, y, pixel) in picture.enumerate_pixels_mut() {
            let (u, v) = ((x as f32 + 0.5) / width, (y as f32 + 0.5) / height);
            let over = sample_bilinear(&mask, u, v)?.0[0];
            if over > 0 {
                let new = sample_bilinear(&drawn, 0.5 + (u - 0.5) * share_x, 0.5 + (v - 0.5) * share_y)?;
                *pixel = blend(*pixel, new, over);
            }
        }

        let mut packed = Cursor::new(Vec::new());
        if clear {
            picture.write_to(&mut packed, ImageFormat::Png).ok()?;
        } else {
            DynamicImage::from(picture)
                .to_rgb8()
                .write_with_encoder(JpegEncoder::new_with_quality(&mut packed, 95))
                .ok()?;
        }

        Some(packed.into_inner())
    }
}

fn blend(old: Rgba<u8>, new: Rgba<u8>, over: u8) -> Rgba<u8> {
    let over = u16::from(over);
    let mix = |at: usize| ((u16::from(old.0[at]) * (255 - over) + u16::from(new.0[at]) * over + 127) / 255) as u8;

    Rgba([mix(0), mix(1), mix(2), mix(3)])
}

pub async fn change(
    work: &Work<'_>,
    photo: StoredFile,
    change: Change,
    words: &str,
    painted: Option<Vec<u8>>,
) -> laravel::Result<StoredFile> {
    if change == Change::Erase && painted.is_none() {
        laravel::abort!(422, "{}", lang::get!("Paint over the place first."));
    }
    if change != Change::Erase && words.is_empty() {
        laravel::abort!(422, "{}", lang::get!("Say what must change."));
    }
    let place = match painted {
        Some(painted) => Some(Place::new(files::bytes(&photo).await?, painted).await?),
        None => None,
    };
    let task = match change {
        Change::Words => words.to_owned(),
        Change::Erase => {
            "Remove what is there and continue what is behind it, as if it had never been in the photo.".to_owned()
        }
        Change::Background => format!(
            "Replace only the background. The new background: {words}. Keep the main subject, its edges, its size and its \
             position exactly as they are and match the light on it to the background."
        ),
    };
    let rules = if place.is_some() {
        "The second image is the same photo with one place painted solid blue. Change only this place in the first image. \
         There must be no blue paint in the result."
    } else {
        "Change only what is asked."
    };
    let prompt = format!(
        "Edit the first image. {task}\n{rules} Everything else, the framing and the proportions stay the same."
    );
    let model = choices::model(work.user.id, Job::ImageEdit).await?;

    media::draw(
        work,
        &model,
        Picture {
            prompt: &prompt,
            shape: None,
            from: vec![photo],
            place,
            label: Some(match change {
                Change::Words | Change::Background => words.to_owned(),
                Change::Erase => lang::get!("Erased"),
            }),
        },
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(picture: impl Into<DynamicImage>) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        picture.into().write_to(&mut bytes, ImageFormat::Png).unwrap();

        bytes.into_inner()
    }

    #[test]
    fn only_the_painted_place_changes() {
        let white = png(image::RgbImage::from_pixel(200, 100, image::Rgb([255; 3])));
        let red = png(image::RgbImage::from_pixel(50, 25, image::Rgb([255, 0, 0])));
        let place = Place {
            original: white,
            mask: image::GrayImage::from_fn(100, 50, |x, _| image::Luma([if x < 40 { 255 } else { 0 }])).into(),
            shown: Vec::new(),
        };
        let joined = files::unpack(&place.join(&red).unwrap()).unwrap().to_rgb8();

        assert_eq!(joined.dimensions(), (200, 100));
        assert_eq!(joined.get_pixel(10, 50).0, [255, 0, 0]);
        assert_eq!(joined.get_pixel(150, 50).0, [255, 255, 255]);
    }
}
