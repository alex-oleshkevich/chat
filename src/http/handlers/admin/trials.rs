use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::task;

use crate::actions::choices;
use crate::actions::trials::{self, Sample, Trial};
use crate::models::Job;

#[laravel::input]
#[validate(anyone)]
pub struct TrialForm {
    role: Job,
    #[validate(max_length(4_000))]
    text: Option<String>,
    #[validate(max_length(4_000))]
    lines: Option<String>,
    #[validate(max_kilobytes(20_480))]
    file: Option<UploadedFile>,
}

pub async fn store(Params(id): Params<i64>, Valid(form): Valid<TrialForm>) -> laravel::Result<Json<Trial>> {
    let TrialForm {
        role,
        text,
        lines,
        file,
    } = form;
    let text = text.unwrap_or_default();
    let model = choices::available(id).await?;
    let file = match file {
        Some(file) => Some((
            file.content_type().map(ToString::to_string).unwrap_or_default(),
            file.bytes().await?.to_vec(),
        )),
        None => None,
    };
    let needs_file = matches!(role, Job::Transcription | Job::ImageEdit);
    laravel::abort_if(model.purpose != role.purpose(), 422)?;
    laravel::abort_if(needs_file && file.is_none(), 422)?;
    laravel::abort_if(role != Job::Transcription && text.trim().is_empty(), 422)?;

    let sample = Sample {
        job: role,
        text,
        lines: lines.unwrap_or_default(),
        file,
    };

    // Paid work runs to its end even when the browser leaves.
    Ok(Json(
        task::spawn(async move { trials::run(&model, sample).await }).await??,
    ))
}
