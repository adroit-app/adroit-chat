//! The `PATH` the user's login shell sets.
//!
//! An app started from the Dock, Finder or a desktop launcher is given the
//! system's bare `PATH`, not the one the user's shell sets up, so the agents
//! the user runs from a terminal are not found on it.

use std::ffi::OsString;
use std::path::Path;
use std::time::Duration;

const MARKER: &str = "__adroit_chat_login_path__";

/// The `PATH` that `shell`, started as an interactive login shell, sets;
/// `None` when it fails or does not finish within `limit`.
pub fn of(shell: &Path, limit: Duration) -> Option<OsString> {
    use std::io::Read;
    use std::process::{Command, Stdio};

    // Interactive too: many users set PATH in .zshrc or config.fish, which a
    // login shell alone does not read. The markers fence the environment off
    // from whatever those files print.
    let script = format!("printf '\\n%s\\n' {MARKER}; /usr/bin/env; printf '\\n%s\\n' {MARKER}");
    let mut child = Command::new(shell)
        .args(["-l", "-i", "-c", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (sent, read) = std::sync::mpsc::channel();
    // A program the rc files leave running may hold stdout open past the
    // shell's exit, so reading stops at the closing marker, not at the end.
    std::thread::spawn(move || {
        let mut output = Vec::new();
        let mut chunk = [0; 4096];
        while let Ok(n @ 1..) = stdout.read(&mut chunk) {
            output.extend_from_slice(&chunk[..n]);
            if parse(&output).is_some() {
                break;
            }
        }
        let _ = sent.send(output);
    });
    let started = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(None) if started.elapsed() < limit => {
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let left = limit.saturating_sub(started.elapsed());
    parse(&read.recv_timeout(left).ok()?)
}

/// The `PATH` in `output`, the environment printed between two markers.
fn parse(output: &[u8]) -> Option<OsString> {
    use std::os::unix::ffi::OsStrExt;

    let lines: Vec<&[u8]> = output.split(|&byte| byte == b'\n').collect();
    let fence = |line: &&[u8]| *line == MARKER.as_bytes();
    let open = lines.iter().position(fence)?;
    let close = open + 1 + lines[open + 1..].iter().position(fence)?;
    lines[open + 1..close]
        .iter()
        .find_map(|line| line.strip_prefix(b"PATH="))
        .map(|path| std::ffi::OsStr::from_bytes(path).to_os_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn shell(dir: &Path, body: &str) -> std::path::PathBuf {
        let path = dir.join("shell");
        // Written by a child, not with `std::fs::write`: a test running
        // beside this one may fork while this process holds the file open
        // for writing, and running it then fails with "Text file busy".
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", "cat > \"$1\" && chmod 755 \"$1\"", "sh"])
            .arg(&path)
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        write!(stdin, "#!/bin/sh\n{body}\n").unwrap();
        drop(stdin);
        assert!(child.wait().unwrap().success());
        path
    }

    #[test]
    fn the_path_is_read_between_the_markers_whatever_the_shell_prints_around_it() {
        let output = format!(
            "Welcome!\nPATH=/noise\n{MARKER}\nHOME=/home/u\nPATH=/a/bin:/usr/bin\n{MARKER}\nPATH=/later\n"
        );
        assert_eq!(
            parse(output.as_bytes()),
            Some(OsString::from("/a/bin:/usr/bin"))
        );
    }

    #[test]
    fn no_path_between_the_markers_is_none() {
        assert_eq!(
            parse(format!("{MARKER}\nHOME=/h\n{MARKER}\n").as_bytes()),
            None
        );
        assert_eq!(parse(b"PATH=/a/bin\n"), None);
        assert_eq!(parse(format!("{MARKER}\nPATH=/a/b").as_bytes()), None);
    }

    #[test]
    fn the_path_a_login_shell_sets_is_taken() {
        let dir = tempfile::tempdir().unwrap();
        let shell = shell(
            dir.path(),
            r#"echo "a greeting"; PATH=/from/login:/usr/bin:/bin exec /bin/sh -c "$4""#,
        );
        assert_eq!(
            of(&shell, Duration::from_secs(10)),
            Some(OsString::from("/from/login:/usr/bin:/bin"))
        );
    }

    #[test]
    fn a_program_the_shell_leaves_running_does_not_hold_the_path_back() {
        let dir = tempfile::tempdir().unwrap();
        let shell = shell(
            dir.path(),
            r#"sleep 30 & PATH=/from/login:/usr/bin:/bin exec /bin/sh -c "$4""#,
        );
        let started = std::time::Instant::now();
        assert_eq!(
            of(&shell, Duration::from_secs(10)),
            Some(OsString::from("/from/login:/usr/bin:/bin"))
        );
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn a_shell_that_does_not_finish_in_time_gives_none() {
        let dir = tempfile::tempdir().unwrap();
        let shell = shell(dir.path(), "exec sleep 30");
        let started = std::time::Instant::now();
        assert_eq!(of(&shell, Duration::from_millis(300)), None);
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn a_shell_that_fails_gives_none() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            of(&shell(dir.path(), "exit 1"), Duration::from_secs(10)),
            None
        );
        assert_eq!(
            of(&dir.path().join("absent"), Duration::from_secs(10)),
            None
        );
    }
}
