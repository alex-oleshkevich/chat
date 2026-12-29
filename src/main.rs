use std::process::ExitCode;

use app::support::jobs;

// mimalloc handles a server's many small, short-lived allocations across threads faster than the system allocator...
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() -> ExitCode {
    let mut words = std::env::args().skip(1);
    if words.next().as_deref() == Some(jobs::COMMAND) {
        return jobs::command(&words.next().unwrap_or_default());
    }

    app::configure().run()
}
