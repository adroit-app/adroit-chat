//! Which agent the Chat talks to, and starting it.

use std::ffi::OsString;
use std::path::PathBuf;

use acp_adapter::claude::{self, ClaudeConfig};

use crate::chat::Chat;

/// The argument after which a program embedding the Chat serves Claude
/// Code's permission prompt tool; see [`serve_permission_tool`].
pub const PERMISSION_TOOL: &str = "--acp-permission-tool";

/// An agent the Chat can run.
#[derive(Clone, Debug, PartialEq)]
pub enum AgentSpec {
    /// The user's own Claude Code, through acp-adapter in-process.
    Claude {
        model: Option<String>,
        resume: Option<String>,
        /// The program and arguments Claude Code starts as its permission
        /// prompt tool; [`permission_helper`] for this program.
        permission_helper: Vec<OsString>,
    },
    /// A program that speaks ACP itself, passed through acp-adapter.
    Acp { program: String, args: Vec<String> },
}

impl AgentSpec {
    /// How the window names the agent.
    pub fn label(&self) -> String {
        match self {
            Self::Claude { .. } => "Claude Code".into(),
            Self::Acp { program, .. } => std::path::Path::new(program)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| program.clone()),
        }
    }

    /// Starts the agent with a session in `cwd`.
    pub fn start(self, cwd: PathBuf) -> std::io::Result<Chat> {
        match self {
            Self::Claude {
                model,
                resume,
                permission_helper,
            } => {
                let mut config = ClaudeConfig::new(permission_helper);
                config.model = model;
                config.resume = resume;
                Chat::start(claude::adapter(config), cwd, true)
            }
            Self::Acp { program, args } => {
                // A wrapped agent is passed through as it is, without the queue.
                Chat::start(acp_adapter::wrap::wrap(program, args), cwd, false)
            }
        }
    }
}

/// This program run as Claude Code's permission prompt tool: itself with
/// [`PERMISSION_TOOL`].
pub fn permission_helper() -> std::io::Result<Vec<OsString>> {
    Ok(vec![
        std::env::current_exe()?.into(),
        PERMISSION_TOOL.into(),
    ])
}

/// When `args` (the program's own, its name first) start it as Claude
/// Code's permission prompt tool, serves the tool on stdio until Claude Code
/// closes it, and returns true. A program embedding the Chat calls this
/// first thing in `main`.
pub fn serve_permission_tool(args: &[OsString]) -> std::io::Result<bool> {
    if args.get(1).and_then(|a| a.to_str()) != Some(PERMISSION_TOOL) {
        return Ok(false);
    }
    let address = args
        .get(2)
        .and_then(|a| a.to_str())
        .ok_or_else(|| std::io::Error::other("the permission tool needs the adapter's address"))?
        .to_string();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    runtime.block_on(claude::permission::serve(
        &address,
        tokio::io::stdin(),
        tokio::io::stdout(),
    ))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_s_agent_is_named_by_its_file() {
        let spec = AgentSpec::Acp {
            program: "/usr/bin/gemini".into(),
            args: vec!["--acp".into()],
        };
        assert_eq!(spec.label(), "gemini");
    }

    #[test]
    fn a_program_started_otherwise_is_not_the_permission_tool() {
        let args: Vec<OsString> = vec!["adroit-chat".into(), "claude".into()];
        assert!(!serve_permission_tool(&args).unwrap());
    }

    #[test]
    fn the_permission_tool_without_an_address_is_an_error() {
        let args: Vec<OsString> = vec!["adroit-chat".into(), PERMISSION_TOOL.into()];
        assert!(serve_permission_tool(&args).is_err());
    }
}
