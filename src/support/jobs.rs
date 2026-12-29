use std::process::{ExitCode, Stdio};
use std::time::Duration;
use std::{env, fs, io};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::Semaphore;
use tokio::time::timeout;
use tokio::try_join;

use crate::actions::exports;
use crate::actions::files::{self, FileKind};
use crate::support::paper;

/// The argument that turns this program into a helper with one job.
pub const COMMAND: &str = "job";
const LONGEST: Duration = Duration::from_secs(20);
const HEAVIEST: u64 = 50 * 1024 * 1024;
const MOST_MEMORY: u64 = 256 * 1024 * 1024;

// shortcut: one line for everybody, so many slow files of one person hold up the rest; a queue with a share for each
// person comes with workers on other machines.
static ROOM: Semaphore = Semaphore::const_new(2);

/// Work on what a stranger or a model wrote. A wrong file can take all the memory or never end, so each job runs in a
/// process of its own, which has limits and knows no secrets.
#[derive(Debug, Serialize, Deserialize)]
pub enum Job {
    Page,
    Pdf,
    Word,
    Excel,
    Read { kind: FileKind, name: String },
    Scan { pages: Option<Vec<usize>> },
}

impl Job {
    /// Nothing when the job failed. The input is fetched when its turn comes, so those in the line are light.
    pub async fn run(&self, input: impl Future<Output = laravel::Result<Vec<u8>>>) -> laravel::Result<Option<Vec<u8>>> {
        let _place = ROOM.acquire().await?;
        let input = input.await?;

        match timeout(LONGEST, self.hand_over(input)).await {
            Ok(Ok(made)) => return Ok(Some(made)),
            Ok(Err(error)) => tracing::warn!(%error, job = self.name(), "a job failed"),
            Err(_) => tracing::warn!(job = self.name(), "a job took too long"),
        }

        Ok(None)
    }

    async fn hand_over(&self, input: Vec<u8>) -> io::Result<Vec<u8>> {
        // Tests are a program of their own, and Cargo tells them where this one is.
        let program = env::var_os("CARGO_BIN_EXE_chat").map_or_else(env::current_exe, |path| Ok(path.into()))?;
        let mut command = Command::new("nice");
        command.args(["-n", "10"]);
        // macOS has no prlimit and does not hold a process to a limit of memory.
        if cfg!(target_os = "linux") {
            // The limit must stand before the program starts, because its allocator takes a large area at once.
            command
                .args(["prlimit", "--core=0"])
                .args(self.most_memory().map(|most| format!("--data={most}")));
        }
        let mut child = command
            .arg(program)
            .arg(COMMAND)
            .arg(serde_json::to_string(self)?)
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(&input).await?;
        }
        drop(input);

        let (mut made, mut words) = (Vec::new(), String::new());
        if let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) {
            let (mut stdout, mut stderr) = (stdout.take(HEAVIEST + 1), stderr.take(10_000));
            try_join!(stdout.read_to_end(&mut made), stderr.read_to_string(&mut words))?;
        }
        if made.len() as u64 > HEAVIEST {
            return Err(io::Error::other("it is too heavy"));
        }
        let status = child.wait().await?;
        if !status.success() {
            return Err(io::Error::other(format!("{status}: {}", words.trim())));
        }

        Ok(made)
    }

    fn work(&self, input: Vec<u8>) -> Result<Vec<u8>, String> {
        let text = |input| String::from_utf8(input).map_err(|error| error.to_string());

        match self {
            Self::Page => paper::draw(&text(input)?).map_err(|error| error.to_string()),
            Self::Pdf => exports::draw_pdf(&text(input)?).map_err(|error| error.to_string()),
            Self::Word => exports::write_docx(&text(input)?).map_err(|error| error.to_string()),
            Self::Excel => {
                let (content, counted): (String, exports::Counted) =
                    serde_json::from_slice(&input).map_err(|error| error.to_string())?;
                exports::write_xlsx(&content, &counted).map_err(|error| error.to_string())
            }
            Self::Read { kind, name } => {
                serde_json::to_vec(&files::read(*kind, name, &input)).map_err(|error| error.to_string())
            }
            Self::Scan { pages } => files::draw_pages(input, pages.clone()),
        }
    }

    /// A page unpacks its photographs, which takes more than any honest file.
    fn most_memory(&self) -> Option<u64> {
        (!matches!(self, Self::Page)).then_some(MOST_MEMORY)
    }

    // The name of a file is not for the log.
    fn name(&self) -> &'static str {
        match self {
            Self::Page => "page",
            Self::Pdf => "pdf",
            Self::Word => "word",
            Self::Excel => "excel",
            Self::Read { .. } => "read",
            Self::Scan { .. } => "scan",
        }
    }
}

/// The helper itself: the input comes in, the result goes out.
pub fn command(job: &str) -> ExitCode {
    // When the memory runs out, the system ends this process and not the server.
    let _ = fs::write("/proc/self/oom_score_adj", "1000");

    match help(job) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

fn help(job: &str) -> Result<(), String> {
    let job: Job = serde_json::from_str(job).map_err(|error| error.to_string())?;
    let mut input = Vec::new();
    io::Read::read_to_end(&mut io::stdin(), &mut input).map_err(|error| error.to_string())?;
    let made = job.work(input)?;

    io::Write::write_all(&mut io::stdout(), &made).map_err(|error| error.to_string())
}
