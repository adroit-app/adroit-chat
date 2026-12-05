//! Running a terminal sign-in method for the user: in a terminal window of
//! their own when one can be opened, otherwise as a command line to copy.

use std::path::Path;

/// `program` with `args` as one line a POSIX shell runs as written.
pub fn command_line(program: &Path, args: &[String]) -> String {
    std::iter::once(program.to_string_lossy().into_owned())
        .chain(args.iter().cloned())
        .map(|word| quote(&word))
        .collect::<Vec<_>>()
        .join(" ")
}

fn quote(word: &str) -> String {
    let plain = !word.is_empty()
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_./=:@%+,".contains(c));
    if plain {
        word.to_string()
    } else {
        format!("'{}'", word.replace('\'', r"'\''"))
    }
}

/// Opens a terminal window running `line` in `cwd`; false when this platform
/// has no terminal this knows how to open, so the user runs it themselves.
pub fn open(line: &str, cwd: &Path) -> std::io::Result<bool> {
    let script = format!("cd {} && {line}", quote(&cwd.to_string_lossy()));
    #[cfg(target_os = "macos")]
    {
        // Terminal opens a `.command` file in a window of its own and runs it.
        let path = std::env::temp_dir().join(format!(
            "adroit-chat-sign-in-{}.command",
            std::process::id()
        ));
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n"))?;
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700))?;
        let status = std::process::Command::new("open")
            .args(["-a", "Terminal"])
            .arg(&path)
            .status()?;
        Ok(status.success())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        match std::process::Command::new("x-terminal-emulator")
            .args(["-e", "sh", "-c", &script])
            .spawn()
        {
            Ok(_) => Ok(true),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error),
        }
    }
    #[cfg(not(unix))]
    {
        let _ = script;
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_words_are_left_as_they_are() {
        let line = command_line(
            Path::new("/Applications/adroit-chat.app/Contents/MacOS/adroit-chat"),
            &["--acp-claude-login".into(), "--login".into()],
        );
        assert_eq!(
            line,
            "/Applications/adroit-chat.app/Contents/MacOS/adroit-chat --acp-claude-login --login"
        );
    }

    #[test]
    fn words_a_shell_would_split_or_read_are_quoted() {
        let line = command_line(Path::new("/My Apps/agent"), &["it's".into(), "".into()]);
        assert_eq!(line, r"'/My Apps/agent' 'it'\''s' ''");
    }
}
