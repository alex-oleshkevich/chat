use std::process::ExitCode;

use app::support::paper;

// mimalloc handles a server's many small, short-lived allocations across threads faster than the system allocator...
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some(paper::COMMAND) {
        return paper::command();
    }

    app::configure().run()
}
