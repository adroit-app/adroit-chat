//! An agent run as its own program, speaking ACP on its stdio.

use std::collections::BTreeMap;
use std::future::Future;
use std::path::PathBuf;
use std::pin::{Pin, pin};
use std::process::ExitStatus;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::task::{Context, Poll};
use std::time::Duration;

use acp_adapter::acp::{ByteStreams, Channel, Client, ConnectTo, ConnectionDriver, Error};
use futures::future::{Either, select};
use futures::task::AtomicWaker;
use futures::{AsyncRead, AsyncReadExt, AsyncWrite};

/// How long the program is given to end once its connection has, and its
/// connection once the program has.
const GRACE: Duration = Duration::from_secs(1);

/// How long the program is given to end once it is asked to.
#[cfg(unix)]
const TERMINATE_GRACE: Duration = Duration::from_secs(2);

/// How much of what the program last wrote to stderr a failure carries.
const STDERR_TAIL: usize = 16 * 1024;

/// The program, started each time a client connects, in `cwd` when given and
/// otherwise where this process runs.
///
/// The SDK's `AcpAgent` starts a program the same way but cannot be given a
/// folder to start it in.
#[derive(Clone, Debug)]
pub(super) struct Program {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    pub cwd: Option<PathBuf>,
}

impl Program {
    fn spawn(&self) -> std::io::Result<async_process::Child> {
        let mut command = std::process::Command::new(&self.program);
        command.args(&self.args).envs(&self.env);
        if let Some(cwd) = &self.cwd {
            command.current_dir(cwd);
        }
        // Its own group, so that ending it ends what a launcher (`npx`,
        // `uvx`) started under it too.
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            std::os::windows::process::CommandExt::creation_flags(&mut command, CREATE_NO_WINDOW);
        }
        async_process::Command::from(command)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
    }
}

/// The started program and its stdio.
struct Started {
    running: Running,
    stdin: Bounded,
    stdout: Watched,
    stderr: async_process::ChildStderr,
}

impl Program {
    fn start(&self) -> Result<Started, Error> {
        let mut running = Running(self.spawn().map_err(|error| {
            Error::internal_error().data(format!("could not start the agent: {error}"))
        })?);
        let child = &mut running.0;
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(Error::internal_error().data("the agent's stdio is not piped"));
        };
        let eof = Arc::new(Eof::default());
        Ok(Started {
            running,
            stdin: Bounded {
                stdin,
                eof: eof.clone(),
                waiting: None,
            },
            stdout: Watched {
                stdout,
                eof,
                held: None,
            },
            stderr,
        })
    }
}

impl ConnectTo<Client> for Program {
    async fn connect_to(
        self,
        client: impl ConnectTo<acp_adapter::acp::Agent>,
    ) -> Result<(), Error> {
        let Started {
            running,
            stdin,
            stdout,
            stderr,
        } = self.start()?;
        let eof = stdout.eof.clone();
        let protocol = ConnectTo::<Client>::connect_to(ByteStreams::new(stdin, stdout), client);
        supervise(running, eof, stderr, protocol).await
    }

    /// As the transport's own, so that a client done with the connection
    /// lets it close the program's stdin and wait for it to end, rather than
    /// dropping it and the program with it.
    fn into_channel_and_future(self) -> (Channel, Option<ConnectionDriver>) {
        match self.start() {
            Ok(Started {
                running,
                stdin,
                stdout,
                stderr,
            }) => {
                let eof = stdout.eof.clone();
                let (channel, driver) =
                    ConnectTo::<Client>::into_channel_and_future(ByteStreams::new(stdin, stdout));
                let driver = driver
                    .expect("the byte transport owns its I/O")
                    .map_future(|protocol| supervise(running, eof, stderr, protocol));
                (channel, Some(driver))
            }
            Err(error) => {
                let (channel, peer) = Channel::duplex();
                let driver = ConnectionDriver::new(async move {
                    drop(peer);
                    Err(error)
                });
                (channel, Some(driver))
            }
        }
    }
}

/// How the program and its connection came to an end.
enum Ended {
    Connection(Result<(), Error>),
    Failed(ExitStatus),
}

/// Runs `protocol` over the program's stdio, reading what it writes to
/// stderr, until both have ended; the program, and its group with it, is
/// ended by then.
async fn supervise(
    mut running: Running,
    eof: Arc<Eof>,
    stderr: async_process::ChildStderr,
    protocol: impl Future<Output = Result<(), Error>>,
) -> Result<(), Error> {
    let kept = Kept::default();
    let mut draining = pin!(keep(stderr, kept.clone()));
    let (ended, drained) = {
        let run = pin!(run(&mut running, &eof, protocol));
        match select(run, draining.as_mut()).await {
            Either::Left((ended, _)) => (ended, false),
            Either::Right(((), run)) => (run.await, true),
        }
    };
    drop(running);
    match ended {
        Ended::Connection(result) => result,
        Ended::Failed(status) => {
            // What it wrote before it ended may still be in the pipe.
            if !drained {
                let _ = tokio::time::timeout(GRACE, draining).await;
            }
            let stderr = kept.text();
            let message = if stderr.is_empty() {
                format!("the agent exited with {status}")
            } else {
                format!("the agent exited with {status}: {stderr}")
            };
            Err(Error::internal_error().data(message))
        }
    }
}

/// Runs `protocol` until it or the program ends, giving the other
/// [`GRACE`] to follow.
async fn run(
    running: &mut Running,
    eof: &Eof,
    protocol: impl Future<Output = Result<(), Error>>,
) -> Ended {
    #[cfg(unix)]
    let group = running.group();
    let protocol = pin!(protocol);
    let mut exit = pin!(running.0.status());
    match select(protocol, exit.as_mut()).await {
        // The protocol closed the program's stdin as it ended: its cue to
        // end too.
        Either::Left((result, _)) => {
            if let Ok(exited) = tokio::time::timeout(GRACE, exit.as_mut()).await {
                return match exited {
                    Ok(status) if result.is_ok() && !status.success() => Ended::Failed(status),
                    _ => Ended::Connection(result),
                };
            }
            // Asked, as a terminal would, before it is ended outright.
            #[cfg(unix)]
            if let Some(group) = group {
                // SAFETY: the group is the one the program was started in.
                unsafe { libc::kill(-group, libc::SIGTERM) };
                let _ = tokio::time::timeout(TERMINATE_GRACE, exit).await;
            }
            Ended::Connection(result)
        }
        Either::Right((Ok(status), _)) if !status.success() => Ended::Failed(status),
        Either::Right((status, protocol)) => {
            eof.exited();
            Ended::Connection(match tokio::time::timeout(GRACE, protocol).await {
                Ok(result) => result,
                Err(_) => status.map(drop).map_err(Error::into_internal_error),
            })
        }
    }
}

/// The started program, ended with everything in its group when dropped.
struct Running(async_process::Child);

impl Running {
    /// The process group the program leads.
    #[cfg(unix)]
    fn group(&self) -> Option<i32> {
        i32::try_from(self.0.id()).ok()
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        #[cfg(unix)]
        if let Some(group) = self.group() {
            // SAFETY: the group is the one the program was started in.
            unsafe { libc::kill(-group, libc::SIGKILL) };
        }
        let _ = self.0.kill();
    }
}

/// The last of what the program wrote to stderr.
#[derive(Clone, Default)]
struct Kept(Arc<Mutex<Vec<u8>>>);

impl Kept {
    fn push(&self, bytes: &[u8]) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.extend_from_slice(bytes);
        if kept.len() > STDERR_TAIL {
            let over = kept.len() - STDERR_TAIL;
            kept.drain(..over);
        }
    }

    fn text(&self) -> String {
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        String::from_utf8_lossy(&kept).trim_end().to_string()
    }
}

/// Reads `stderr` into `kept` until it ends.
async fn keep(mut stderr: async_process::ChildStderr, kept: Kept) {
    let mut buffer = [0; 8 * 1024];
    while let Ok(read) = stderr.read(&mut buffer).await {
        if read == 0 {
            break;
        }
        kept.push(&buffer[..read]);
    }
}

/// Whether the program's stdout has ended, and the write waiting on its
/// stdin to hear of it; and whether the program has, and the read waiting
/// on its stdout to hear of it.
#[derive(Default)]
struct Eof {
    seen: AtomicBool,
    writer: AtomicWaker,
    exited: AtomicBool,
    reader: AtomicWaker,
}

impl Eof {
    /// Tells the read waiting on the program's stdout that it ended well.
    fn exited(&self) {
        self.exited.store(true, Ordering::Release);
        self.reader.wake();
    }
}

/// The program's stdout, which says when it ends, and whose end the
/// connection hears of once the program's exit is seen, or [`GRACE`] after:
/// a program that fails closes its stdout as it exits, and the connection
/// hearing of that first would fail what it waits on with no more than the
/// transport closing, before the program's stderr could say why.
struct Watched {
    stdout: async_process::ChildStdout,
    eof: Arc<Eof>,
    held: Option<Pin<Box<tokio::time::Sleep>>>,
}

impl AsyncRead for Watched {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut [u8],
    ) -> Poll<std::io::Result<usize>> {
        let read = Pin::new(&mut self.stdout).poll_read(cx, buf);
        if !matches!(read, Poll::Ready(Ok(0))) || buf.is_empty() {
            return read;
        }
        self.eof.seen.store(true, Ordering::Release);
        self.eof.writer.wake();
        self.eof.reader.register(cx.waker());
        if self.eof.exited.load(Ordering::Acquire) {
            return read;
        }
        let held = self
            .held
            .get_or_insert_with(|| Box::pin(tokio::time::sleep(GRACE)));
        match held.as_mut().poll(cx) {
            Poll::Ready(()) => read,
            Poll::Pending => Poll::Pending,
        }
    }
}

/// The program's stdin, whose writes fail once they have waited [`GRACE`]
/// after its stdout ended: a program that stops writing and reading but
/// runs on would otherwise hold a write, and the connection with it,
/// forever. Until then, a program that still reads is written to.
struct Bounded {
    stdin: async_process::ChildStdin,
    eof: Arc<Eof>,
    waiting: Option<Pin<Box<tokio::time::Sleep>>>,
}

impl Bounded {
    /// Whether a write that is waiting has waited too long.
    fn stalled(&mut self, cx: &mut Context<'_>) -> bool {
        self.eof.writer.register(cx.waker());
        if !self.eof.seen.load(Ordering::Acquire) {
            return false;
        }
        let waiting = self
            .waiting
            .get_or_insert_with(|| Box::pin(tokio::time::sleep(GRACE)));
        waiting.as_mut().poll(cx).is_ready()
    }

    fn finish<T>(
        &mut self,
        cx: &mut Context<'_>,
        poll: Poll<std::io::Result<T>>,
    ) -> Poll<std::io::Result<T>> {
        match poll {
            Poll::Pending if self.stalled(cx) => Poll::Ready(Err(std::io::Error::new(
                std::io::ErrorKind::BrokenPipe,
                "the agent stopped reading",
            ))),
            Poll::Pending => Poll::Pending,
            ready => {
                self.waiting = None;
                ready
            }
        }
    }
}

impl AsyncWrite for Bounded {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        let this = &mut *self;
        let poll = Pin::new(&mut this.stdin).poll_write(cx, buf);
        this.finish(cx, poll)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        let this = &mut *self;
        let poll = Pin::new(&mut this.stdin).poll_flush(cx);
        this.finish(cx, poll)
    }

    fn poll_close(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        let this = &mut *self;
        let poll = Pin::new(&mut this.stdin).poll_close(cx);
        this.finish(cx, poll)
    }
}
