//! Running a terminal sign-in method for the user: in a terminal window of
//! their own when one can be opened, otherwise as a command line to copy.

use std::path::{Path, PathBuf};

use crate::bridge::TerminalMethod;

/// The command the agent was started as, which its terminal sign-in methods
/// run again with what they add.
#[derive(Clone, Debug, PartialEq)]
pub struct Invocation {
    pub program: PathBuf,
    pub args: Vec<String>,
}

impl Invocation {
    /// The command `method` runs, as one line a POSIX shell runs as written:
    /// its variables assigned before the command, its arguments after the
    /// agent's own.
    pub fn line(&self, method: &TerminalMethod) -> String {
        // A shell takes `NAME=value` before a command as an assignment only
        // for a name it could declare; `env` sets any other.
        let via_env = method.env.keys().any(|name| !is_shell_name(name));
        let assignments = method.env.iter().map(|(name, value)| {
            if via_env {
                quote(&format!("{name}={value}"))
            } else {
                format!("{name}={}", quote(value))
            }
        });
        via_env
            .then(|| "env".to_string())
            .into_iter()
            .chain(assignments)
            .chain(
                std::iter::once(self.program.to_string_lossy().into_owned())
                    .chain(self.args.iter().cloned())
                    .chain(method.args.iter().cloned())
                    .map(|word| quote(&word)),
            )
            .collect::<Vec<_>>()
            .join(" ")
    }
}

fn is_shell_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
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

    fn invocation(program: &str, args: &[&str]) -> Invocation {
        Invocation {
            program: program.into(),
            args: args.iter().map(|a| a.to_string()).collect(),
        }
    }

    fn method(args: &[&str], env: &[(&str, &str)]) -> TerminalMethod {
        TerminalMethod {
            args: args.iter().map(|a| a.to_string()).collect(),
            env: env
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
        }
    }

    #[test]
    fn plain_words_are_left_as_they_are() {
        let line = invocation(
            "/Applications/adroit-chat.app/Contents/MacOS/adroit-chat",
            &[],
        )
        .line(&method(&["--acp-claude-login", "--login"], &[]));
        assert_eq!(
            line,
            "/Applications/adroit-chat.app/Contents/MacOS/adroit-chat --acp-claude-login --login"
        );
    }

    #[test]
    fn words_a_shell_would_split_or_read_are_quoted() {
        let line = invocation("/My Apps/agent", &[]).line(&method(&["it's", ""], &[]));
        assert_eq!(line, r"'/My Apps/agent' 'it'\''s' ''");
    }

    #[test]
    fn a_method_s_arguments_follow_those_the_agent_was_started_with() {
        let line = invocation("node", &["/opt/agent.js"]).line(&method(&["login"], &[]));
        assert_eq!(line, "node /opt/agent.js login");
    }

    #[test]
    fn a_method_s_environment_is_assigned_before_the_command() {
        let line = invocation("agent", &[])
            .line(&method(&["login"], &[("MODE", "a b"), ("HOME_DIR", "/h")]));
        assert_eq!(line, "HOME_DIR=/h MODE='a b' agent login");
    }

    #[test]
    fn a_variable_a_shell_cannot_assign_is_set_through_env() {
        let line = invocation("agent", &[]).line(&method(&[], &[("A-B", "1"), ("C", "2")]));
        assert_eq!(line, "env A-B=1 C=2 agent");
    }
}
