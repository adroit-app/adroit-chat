//! The agents the Chat runs, as a host describes them, and the kinds of
//! agent they are.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// An agent as a host describes it: a kind of agent with the values it
/// needs, under an id and a name of the host's.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(flatten)]
    pub kind: Kind,
    /// The values a session starts with that it can change once it runs,
    /// by the id of the session option.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub defaults: BTreeMap<String, String>,
    /// The agent's program, when it is not the kind's own command.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<PathBuf>,
    /// Arguments added to those the kind is started with.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    /// Environment variables set over the app's.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
}

/// Which agent runs, with the values it is started with.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Kind {
    Claude {
        /// The Claude Code configuration folder, which holds its sign-in.
        #[serde(rename = "configDir", default, skip_serializing_if = "Option::is_none")]
        config_dir: Option<PathBuf>,
    },
    Codex {
        /// Codex's home folder, which holds its sign-in and configuration.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        home: Option<PathBuf>,
    },
    Gemini {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        model: Option<String>,
    },
    Qwen {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        model: Option<String>,
    },
    #[serde(rename = "opencode")]
    OpenCode,
    Goose,
    Pi {
        /// A model as Pi names it.
        model: String,
    },
    Acp {
        /// The program and its arguments.
        command: Vec<String>,
    },
}

/// The kinds that can start without any value of the user's, by their
/// name, the command they run as and how they are named.
pub const BY_THEMSELVES: &[(&str, &str, &str)] = &[
    ("claude", "claude", "Claude Code"),
    ("codex", "codex", "Codex"),
    ("gemini", "gemini", "Gemini CLI"),
    ("qwen", "qwen", "Qwen Code"),
    ("opencode", "opencode", "OpenCode"),
    ("goose", "goose", "Goose"),
];

impl Kind {
    /// The kind's name, as `kind` holds it.
    pub fn name(&self) -> &'static str {
        match self {
            Self::Claude { .. } => "claude",
            Self::Codex { .. } => "codex",
            Self::Gemini { .. } => "gemini",
            Self::Qwen { .. } => "qwen",
            Self::OpenCode => "opencode",
            Self::Goose => "goose",
            Self::Pi { .. } => "pi",
            Self::Acp { .. } => "acp",
        }
    }

    /// How the kind is named.
    pub fn label(&self) -> &'static str {
        match self {
            Self::Pi { .. } => "Pi",
            Self::Acp { .. } => "ACP agent",
            other => BY_THEMSELVES
                .iter()
                .find(|(name, ..)| *name == other.name())
                .map(|(.., label)| *label)
                .unwrap_or_default(),
        }
    }

    /// The kind as it runs by itself, by its name; none for a kind that
    /// needs a value of the user's.
    pub fn by_itself(name: impl AsRef<str>) -> Option<Kind> {
        Some(match name.as_ref() {
            "claude" => Self::Claude { config_dir: None },
            "codex" => Self::Codex { home: None },
            "gemini" => Self::Gemini { model: None },
            "qwen" => Self::Qwen { model: None },
            "opencode" => Self::OpenCode,
            "goose" => Self::Goose,
            _ => return None,
        })
    }
}

impl Agent {
    /// How the agent is named: its name, or its kind's.
    pub fn label(&self) -> String {
        self.name
            .clone()
            .unwrap_or_else(|| self.kind.label().to_string())
    }

    /// The kind `name` names, as it runs by itself, as an agent of that id.
    pub fn by_itself(name: impl AsRef<str>) -> Option<Agent> {
        let name = name.as_ref();
        Kind::by_itself(name).map(|kind| Agent {
            id: name.to_string(),
            name: None,
            kind,
            defaults: BTreeMap::new(),
            program: None,
            args: Vec::new(),
            env: BTreeMap::new(),
        })
    }
}

/// `path` with a leading `~` read as `home`.
pub fn expanded(path: impl AsRef<str>, home: Option<&Path>) -> PathBuf {
    let path = path.as_ref();
    let separator = |c: char| c == '/' || (cfg!(windows) && c == '\\');
    match (path.strip_prefix('~'), home) {
        (Some(""), Some(home)) => home.to_path_buf(),
        (Some(rest), Some(home)) if rest.starts_with(separator) => {
            home.join(rest.trim_start_matches(separator))
        }
        _ => PathBuf::from(path),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn a_leading_tilde_is_the_home_folder() {
        let home = Path::new("/home/me");
        assert_eq!(expanded("~", Some(home)), PathBuf::from("/home/me"));
        assert_eq!(expanded("~/src", Some(home)), PathBuf::from("/home/me/src"));
        assert_eq!(expanded("~other", Some(home)), PathBuf::from("~other"));
        assert_eq!(expanded("/abs", Some(home)), PathBuf::from("/abs"));
        assert_eq!(expanded("~/src", None), PathBuf::from("~/src"));
    }

    #[cfg(windows)]
    #[test]
    fn on_windows_a_tilde_takes_either_separator() {
        let home = Path::new(r"C:\Users\me");
        assert_eq!(
            expanded(r"~\src", Some(home)),
            PathBuf::from(r"C:\Users\me\src")
        );
        assert_eq!(
            expanded("~/src", Some(home)),
            PathBuf::from(r"C:\Users\me\src")
        );
    }

    #[test]
    fn a_kind_that_needs_a_value_of_the_user_s_does_not_run_by_itself() {
        assert_eq!(Agent::by_itself("pi"), None);
        assert_eq!(Agent::by_itself("acp"), None);
        assert_eq!(Agent::by_itself("aider"), None);
        assert_eq!(
            Agent::by_itself("codex").unwrap().kind,
            Kind::Codex { home: None }
        );
    }
}
