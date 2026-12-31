use laravel::config::Section;
use laravel::time::ExactDuration;

#[derive(Debug, Clone, Section)]
pub struct Loops {
    /// A provider that sends nothing for this long ends the run of a task. Its schedule would wait behind it for hours.
    #[env("LOOP_PATIENCE", seconds, default = 480)]
    pub patience: ExactDuration,
    /// How many runs go on together. The rest wait for their turn, so that chats have the server too.
    #[env("LOOPS_AT_ONCE", default = 10)]
    pub at_once: i64,
}

impl Loops {
    pub fn current() -> Self {
        laravel::config().section::<Self>().clone()
    }
}
