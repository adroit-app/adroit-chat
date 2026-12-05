//! The command line: which agent to run, and where.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use adroit_chat::AgentSpec;
use clap::{CommandFactory, Parser, Subcommand};

#[derive(Debug, Parser)]
#[command(
    name = "adroit-chat",
    version,
    about = "A chat window for a coding agent, in the current directory"
)]
pub struct Cli {
    /// The directory the agent works in; the current one by default.
    #[arg(long, global = true)]
    pub cwd: Option<PathBuf>,
    /// Run an agent that speaks ACP itself: `--acp -- <command>…`.
    #[arg(long, requires = "command")]
    pub acp: bool,
    /// The command of the agent `--acp` runs.
    #[arg(last = true, requires = "acp")]
    pub command: Vec<String>,
    #[command(subcommand)]
    pub agent: Option<Agent>,
}

#[derive(Debug, Subcommand)]
pub enum Agent {
    /// The user's own Claude Code, signed in as it is.
    Claude {
        /// The model Claude Code uses.
        #[arg(long)]
        model: Option<String>,
        /// A Claude Code session to continue.
        #[arg(long)]
        resume: Option<String>,
    },
}

/// What the program does when started.
#[derive(Debug, PartialEq)]
pub enum Launch {
    /// A window with the agent's session in `cwd`.
    Chat {
        agent: AgentSpec,
        cwd: PathBuf,
        title: String,
    },
    /// Started with no agent, as from Finder: a window saying how to start it.
    Usage,
}

/// What to do for `args` (the program's name first), run from `here`, with
/// `helper` serving Claude Code's permission prompt tool.
pub fn launch(
    args: impl IntoIterator<Item = OsString>,
    here: &Path,
    helper: Vec<OsString>,
) -> Result<Launch, clap::Error> {
    let cli = Cli::try_parse_from(args)?;
    let agent = match (cli.acp, cli.agent) {
        (true, Some(_)) => {
            return Err(Cli::command().error(
                clap::error::ErrorKind::ArgumentConflict,
                "name an agent or `--acp -- <command>`, not both",
            ));
        }
        (true, None) => {
            let (program, args) = cli.command.split_first().expect("required by clap");
            AgentSpec::Acp {
                program: program.clone(),
                args: args.to_vec(),
            }
        }
        (false, Some(Agent::Claude { model, resume })) => AgentSpec::Claude {
            model,
            resume,
            permission_helper: helper,
        },
        (false, None) => return Ok(Launch::Usage),
    };
    let cwd = match cli.cwd {
        Some(cwd) if cwd.is_absolute() => cwd,
        Some(cwd) => here.join(cwd),
        None => here.to_path_buf(),
    };
    let title = title(&cwd, &agent);
    Ok(Launch::Chat { agent, cwd, title })
}

/// The window's title: the folder, then the agent.
pub fn title(cwd: &Path, agent: &AgentSpec) -> String {
    let folder = cwd
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| cwd.display().to_string());
    format!("{folder} — {}", agent.label())
}

/// How to start the program, for a window or a terminal.
pub const USAGE: &str = "\
adroit-chat opens a chat with a coding agent in a folder. Start it from a terminal, in the folder:

  adroit-chat claude [--model <model>] [--resume <session>]
  adroit-chat --acp -- <agent that speaks ACP>…

--cwd <dir> works in another folder.";

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn run(args: &[&str]) -> Result<Launch, clap::Error> {
        launch(
            args.iter().map(OsString::from),
            Path::new("/work/app"),
            vec!["/bin/adroit-chat".into(), "--acp-permission-tool".into()],
        )
    }

    #[test]
    fn claude_runs_in_the_current_directory_with_its_model_and_session() {
        assert_eq!(
            run(&["adroit-chat", "claude", "--model", "opus", "--resume", "s1"]).unwrap(),
            Launch::Chat {
                agent: AgentSpec::Claude {
                    model: Some("opus".into()),
                    resume: Some("s1".into()),
                    permission_helper: vec![
                        "/bin/adroit-chat".into(),
                        "--acp-permission-tool".into()
                    ],
                },
                cwd: "/work/app".into(),
                title: "app — Claude Code".into(),
            }
        );
    }

    #[test]
    fn an_acp_agent_is_the_command_after_a_double_dash() {
        let Launch::Chat { agent, title, .. } =
            run(&["adroit-chat", "--acp", "--", "gemini", "--experimental-acp"]).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(
            agent,
            AgentSpec::Acp {
                program: "gemini".into(),
                args: vec!["--experimental-acp".into()]
            }
        );
        assert_eq!(title, "app — gemini");
    }

    #[test]
    fn cwd_names_another_directory_relative_to_the_current_one() {
        let Launch::Chat { cwd, .. } = run(&["adroit-chat", "claude", "--cwd", "../lib"]).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(cwd, Path::new("/work/app/../lib"));
        let Launch::Chat { cwd, .. } = run(&["adroit-chat", "--cwd", "/x", "claude"]).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(cwd, Path::new("/x"));
    }

    #[test]
    fn started_without_an_agent_it_says_how_to_start_it() {
        assert_eq!(run(&["adroit-chat"]).unwrap(), Launch::Usage);
    }

    #[test]
    fn acp_without_a_command_is_refused() {
        assert!(run(&["adroit-chat", "--acp"]).is_err());
    }

    #[test]
    fn acp_and_claude_together_are_refused() {
        assert!(run(&["adroit-chat", "--acp", "claude"]).is_err());
    }
}
