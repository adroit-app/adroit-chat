//! Opening what the user clicks in the Chat with the system: a file in its
//! default app, a web or mail link in the browser. The Chat's page never
//! navigates; it asks for these through the plugin.

use std::path::Path;

/// Whether `url` is one the system may be asked to open: a web or mail link.
pub fn is_web_link(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    ["https://", "http://", "mailto:"]
        .iter()
        .any(|scheme| lower.starts_with(scheme) && lower.len() > scheme.len())
}

/// Opens `target` (an existing file's absolute path, or a web link) with the
/// program the system opens it with.
pub fn open(target: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");
    #[cfg(not(windows))]
    command.arg(target);
    #[cfg(windows)]
    let mut command = windows_open(target);
    command.spawn().map(|_| ())
}

/// Opens `target` on Windows through Explorer, not `cmd /C start`: cmd would
/// read `&`, `|`, `^` and `%…%` in a link as its own syntax and run what follows.
#[cfg(any(windows, test))]
fn windows_open(target: &str) -> std::process::Command {
    let mut command = std::process::Command::new("explorer");
    command.arg(target);
    command
}

/// Shows the file at `path` in the system's file manager: selected in its
/// folder where the system can do that, its folder opened elsewhere.
pub fn reveal(path: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = std::process::Command::new("open");
        command.arg("-R").arg(path);
        command
    };
    #[cfg(windows)]
    let mut command = {
        let mut command = std::process::Command::new("explorer");
        command.arg(format!("/select,{}", path.display()));
        command
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut command = std::process::Command::new("xdg-open");
        command.arg(path.parent().unwrap_or(path));
        command
    };
    command.spawn().map(|_| ())
}

/// Opens the file at `path`, which must be absolute and exist.
pub fn open_file(path: &str) -> std::io::Result<()> {
    let file = Path::new(path);
    if !file.is_absolute() || !file.exists() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("no file at {path}"),
        ));
    }
    open(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn on_windows_a_target_is_one_argument_to_a_program_no_shell_reads() {
        let target = "https://example.com/?a=1&calc.exe|x^y\"%PATH%";
        let command = windows_open(target);
        assert_eq!(command.get_program(), "explorer");
        assert_eq!(command.get_args().collect::<Vec<_>>(), vec![target]);
    }

    #[test]
    fn web_and_mail_links_may_be_opened() {
        assert!(is_web_link("https://example.com/docs"));
        assert!(is_web_link("HTTP://example.com"));
        assert!(is_web_link("mailto:a@example.com"));
    }

    #[test]
    fn other_schemes_and_bare_schemes_may_not() {
        for url in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "https://",
            "ftp://x",
            "/a",
        ] {
            assert!(!is_web_link(url), "{url}");
        }
    }

    #[test]
    fn a_file_that_is_not_there_or_not_absolute_is_not_opened() {
        assert!(open_file("relative.ts").is_err());
        assert!(open_file("/no/such/file/anywhere.ts").is_err());
    }
}
