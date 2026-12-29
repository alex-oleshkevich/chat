use laravel::config::Section;
use laravel::time::ExactDuration;

#[derive(Debug, Clone, Section)]
pub struct Comparison {
    /// A model that says nothing for this long is not waited for, because the others have answered.
    #[env("COMPARISON_PATIENCE", seconds, default = 120)]
    pub patience: ExactDuration,
}

impl Comparison {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }
}
