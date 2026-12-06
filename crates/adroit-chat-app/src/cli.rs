//! The command line: which agent to run, and where.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use adroit_chat::AgentSpec;
use clap::{CommandFactory, Parser, Subcommand};

use crate::link;
use serde_json::Value;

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
        /// The model Claude Code uses; the settings' `claude.model` when left out.
        #[arg(long)]
        model: Option<String>,
        /// Claude Code's permission mode; the settings' `claude.permissionMode` when left out.
        #[arg(long)]
        permission_mode: Option<String>,
        /// A Claude Code session to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
    },
    /// The user's own Codex, signed in as it is.
    Codex {
        /// The model Codex uses; the settings' `codex.model` when left out.
        #[arg(long)]
        model: Option<String>,
        /// A Codex thread to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
    },
    /// The user's own Gemini CLI, signed in as it is or signing in in the window.
    Gemini {
        /// The model Gemini CLI uses; its settings decide when left out.
        #[arg(long)]
        model: Option<String>,
        /// A Gemini CLI session to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
    },
    /// The user's own OpenCode, with its configuration; its model is chosen in the session.
    #[command(name = "opencode")]
    OpenCode {
        /// An OpenCode session to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
    },
    /// The user's own Goose, with the provider it is configured with.
    Goose {
        /// A Goose session to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
    },
    /// The user's own Qwen Code, signed in as it is.
    Qwen {
        /// The model Qwen Code uses; its settings decide when left out.
        #[arg(long)]
        model: Option<String>,
        /// A Qwen Code session to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
    },
    /// The user's own Pi, signed in to its providers as it is.
    Pi {
        /// The model Pi uses, as `pi --model` takes it; its settings decide when left out.
        #[arg(long)]
        model: Option<String>,
        /// A Pi session to continue.
        #[arg(long)]
        resume: Option<String>,
        /// Continue a copy of the `--resume` session, leaving the session itself as it is.
        #[arg(long, requires = "resume")]
        fork: bool,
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
        /// Continue a copy of the session `agent` continues, leaving it as it is.
        fork: bool,
    },
    /// Started with no agent, as from Finder: a window with the start form,
    /// these its defaults.
    Form(Defaults),
    /// Started with one of the app's links alone, as the system opens one.
    Link(String),
}

/// What the start form starts with: the agent, the folder and the command of
/// an ACP agent, as far as the command line or the window it opens from says.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Defaults {
    /// The agent's name on the command line (`claude`, `gemini` and the
    /// rest), or `acp`.
    pub agent: Option<String>,
    pub cwd: Option<PathBuf>,
    pub command: Option<String>,
    /// A session to continue, which the form starts with when continuing it
    /// needs the user's word.
    pub resume: Option<String>,
}

/// What to do for `args` (the program's name first), run from `here`, with
/// `helper` serving Claude Code's permission prompt tool and `settings` (the
/// user's `settings.json`) saying what the command line leaves out.
pub fn launch(
    args: impl IntoIterator<Item = OsString>,
    here: &Path,
    helper: Vec<OsString>,
    settings: &Value,
) -> Result<Launch, clap::Error> {
    let args: Vec<OsString> = args.into_iter().collect();
    if let [_, arg] = args.as_slice()
        && let Some(arg) = arg.to_str()
        && link::is_link(arg)
    {
        return Ok(Launch::Link(arg.to_string()));
    }
    let cli = Cli::try_parse_from(args)?;
    let cwd = match &cli.cwd {
        Some(cwd) if cwd.is_absolute() => Some(cwd.clone()),
        Some(cwd) => Some(here.join(cwd)),
        // Started from Finder the folder is the root, where no one works.
        None if here == Path::new("/") => None,
        None => Some(here.to_path_buf()),
    };
    let form = |agent: Option<&str>| {
        Ok(Launch::Form(Defaults {
            agent: agent.map(str::to_string),
            cwd: cwd.clone(),
            command: None,
            resume: None,
        }))
    };
    let fork = match &cli.agent {
        Some(
            Agent::Claude { fork, .. }
            | Agent::Codex { fork, .. }
            | Agent::Gemini { fork, .. }
            | Agent::OpenCode { fork, .. }
            | Agent::Goose { fork, .. }
            | Agent::Qwen { fork, .. }
            | Agent::Pi { fork, .. },
        ) => *fork,
        None => false,
    };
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
        (
            false,
            Some(Agent::Claude {
                model,
                permission_mode,
                resume,
                ..
            }),
        ) => claude(settings, model, permission_mode, resume, helper),
        (false, Some(Agent::Codex { model, resume, .. })) => codex(settings, model, resume),
        (false, Some(Agent::Gemini { model, resume, .. })) => AgentSpec::Gemini { model, resume },
        (false, Some(Agent::OpenCode { resume, .. })) => AgentSpec::OpenCode { resume },
        (false, Some(Agent::Goose { resume, .. })) => AgentSpec::Goose { resume },
        (false, Some(Agent::Qwen { model, resume, .. })) => AgentSpec::Qwen { model, resume },
        (false, Some(Agent::Pi { model, resume, .. })) => AgentSpec::Pi { model, resume },
        (false, None) if cwd.is_none() => return form(settings["defaultAgent"].as_str()),
        (false, None) => {
            match named(
                settings["defaultAgent"].as_str().unwrap_or_default(),
                settings,
                None,
                helper,
            ) {
                Some(agent) => agent,
                None => return form(None),
            }
        }
    };
    let cwd = cwd.unwrap_or_else(|| here.to_path_buf());
    let title = title(&cwd, &agent);
    Ok(Launch::Chat {
        agent,
        cwd,
        title,
        fork,
    })
}

/// Claude Code, with what the command line leaves out from `settings`.
pub fn claude(
    settings: &Value,
    model: Option<String>,
    permission_mode: Option<String>,
    resume: Option<String>,
    helper: Vec<OsString>,
) -> AgentSpec {
    let setting = |key: &str| settings["claude"][key].as_str().map(str::to_string);
    AgentSpec::Claude {
        model: model.or_else(|| setting("model")),
        permission_mode: permission_mode.or_else(|| setting("permissionMode")),
        resume,
        permission_helper: helper,
    }
}

/// The agents the command line names by themselves, `acp` aside.
pub const AGENTS: &[&str] = &[
    "claude", "codex", "gemini", "opencode", "goose", "qwen", "pi",
];

/// The agent the command line names `name` (`acp` aside), as it runs
/// with no options but `resume`; none for a name it does not take.
pub fn named(
    name: &str,
    settings: &Value,
    resume: Option<String>,
    helper: Vec<OsString>,
) -> Option<AgentSpec> {
    Some(match name {
        "claude" => claude(settings, None, None, resume, helper),
        "codex" => codex(settings, None, resume),
        "gemini" => AgentSpec::Gemini {
            model: None,
            resume,
        },
        "opencode" => AgentSpec::OpenCode { resume },
        "goose" => AgentSpec::Goose { resume },
        "qwen" => AgentSpec::Qwen {
            model: None,
            resume,
        },
        "pi" => AgentSpec::Pi {
            model: None,
            resume,
        },
        _ => return None,
    })
}

/// Codex, with what the command line leaves out from `settings`.
pub fn codex(settings: &Value, model: Option<String>, resume: Option<String>) -> AgentSpec {
    AgentSpec::Codex {
        model: model.or_else(|| settings["codex"]["model"].as_str().map(str::to_string)),
        resume,
    }
}

/// The window's title: the folder, then the agent.
pub fn title(cwd: &Path, agent: &AgentSpec) -> String {
    let folder = cwd
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| cwd.display().to_string());
    format!("{folder} — {}", agent.label())
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn run(args: &[&str]) -> Result<Launch, clap::Error> {
        run_with(args, &serde_json::json!({}))
    }

    fn run_with(args: &[&str], settings: &Value) -> Result<Launch, clap::Error> {
        launch(
            args.iter().map(OsString::from),
            Path::new("/work/app"),
            vec!["/bin/adroit-chat".into(), "--acp-permission-tool".into()],
            settings,
        )
    }

    #[test]
    fn claude_runs_in_the_current_directory_with_its_model_and_session() {
        assert_eq!(
            run(&["adroit-chat", "claude", "--model", "opus", "--resume", "s1"]).unwrap(),
            Launch::Chat {
                agent: AgentSpec::Claude {
                    model: Some("opus".into()),
                    permission_mode: None,
                    resume: Some("s1".into()),
                    permission_helper: vec![
                        "/bin/adroit-chat".into(),
                        "--acp-permission-tool".into()
                    ],
                },
                cwd: "/work/app".into(),
                title: "app — Claude Code".into(),
                fork: false,
            }
        );
    }

    #[test]
    fn codex_runs_in_the_current_directory_with_its_model_and_thread() {
        assert_eq!(
            run(&[
                "adroit-chat",
                "codex",
                "--model",
                "gpt-5.5",
                "--resume",
                "t1"
            ])
            .unwrap(),
            Launch::Chat {
                agent: AgentSpec::Codex {
                    model: Some("gpt-5.5".into()),
                    resume: Some("t1".into()),
                },
                cwd: "/work/app".into(),
                title: "app — Codex".into(),
                fork: false,
            }
        );
    }

    #[test]
    fn the_settings_say_which_model_codex_uses_when_the_command_line_does_not() {
        let settings = serde_json::json!({ "codex": { "model": "gpt-5.5" } });
        let Launch::Chat { agent, .. } = run_with(&["adroit-chat", "codex"], &settings).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(
            agent,
            AgentSpec::Codex {
                model: Some("gpt-5.5".into()),
                resume: None
            }
        );
        let Launch::Chat { agent, .. } =
            run_with(&["adroit-chat", "codex", "--model", "o4"], &settings).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(
            agent,
            AgentSpec::Codex {
                model: Some("o4".into()),
                resume: None
            }
        );
    }

    #[test]
    fn codex_as_the_default_agent_runs_when_none_is_named() {
        let settings = serde_json::json!({ "defaultAgent": "codex", "codex": { "model": "o4" } });
        let Launch::Chat { agent, title, .. } = run_with(&["adroit-chat"], &settings).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(
            agent,
            AgentSpec::Codex {
                model: Some("o4".into()),
                resume: None
            }
        );
        assert_eq!(title, "app — Codex");
    }

    #[test]
    fn the_agents_acp_adapter_runs_are_named_on_the_command_line_with_their_options() {
        let chat = |args: &[&str]| match run(args).unwrap() {
            Launch::Chat { agent, title, .. } => (agent, title),
            other => panic!("a chat, not {other:?}"),
        };
        assert_eq!(
            chat(&[
                "adroit-chat",
                "gemini",
                "--model",
                "gemini-2.5-pro",
                "--resume",
                "s1"
            ]),
            (
                AgentSpec::Gemini {
                    model: Some("gemini-2.5-pro".into()),
                    resume: Some("s1".into()),
                },
                "app — Gemini CLI".into()
            )
        );
        assert_eq!(
            chat(&["adroit-chat", "opencode", "--resume", "ses_1"]).0,
            AgentSpec::OpenCode {
                resume: Some("ses_1".into())
            }
        );
        assert_eq!(
            chat(&["adroit-chat", "goose"]).0,
            AgentSpec::Goose { resume: None }
        );
        assert_eq!(
            chat(&["adroit-chat", "qwen", "--model", "qwen3-coder-plus"]).0,
            AgentSpec::Qwen {
                model: Some("qwen3-coder-plus".into()),
                resume: None,
            }
        );
        assert_eq!(
            chat(&["adroit-chat", "pi", "--model", "sonnet:high"]).0,
            AgentSpec::Pi {
                model: Some("sonnet:high".into()),
                resume: None,
            }
        );
        assert!(run(&["adroit-chat", "goose", "--model", "x"]).is_err());
    }

    #[test]
    fn any_agent_the_window_runs_by_name_can_be_the_default() {
        for (name, label) in [
            ("gemini", "Gemini CLI"),
            ("opencode", "OpenCode"),
            ("goose", "Goose"),
            ("qwen", "Qwen Code"),
            ("pi", "Pi"),
        ] {
            let settings = serde_json::json!({ "defaultAgent": name });
            let Launch::Chat { title, .. } = run_with(&["adroit-chat"], &settings).unwrap() else {
                panic!("a chat")
            };
            assert_eq!(title, format!("app — {label}"));
        }
        let unknown = serde_json::json!({ "defaultAgent": "acp" });
        assert!(matches!(
            run_with(&["adroit-chat"], &unknown).unwrap(),
            Launch::Form(_)
        ));
    }

    #[test]
    fn every_agent_the_command_line_names_by_itself_is_one_it_runs() {
        for name in AGENTS {
            assert!(
                named(name, &Value::Null, None, Vec::new()).is_some(),
                "{name}"
            );
        }
        assert!(named("acp", &Value::Null, None, Vec::new()).is_none());
    }

    #[test]
    fn a_link_alone_on_the_command_line_is_opened_as_one() {
        assert_eq!(
            run(&["adroit-chat", "adroit-chat://resume?agent=claude"]).unwrap(),
            Launch::Link("adroit-chat://resume?agent=claude".into())
        );
        assert!(run(&["adroit-chat", "claude", "adroit-chat://resume"]).is_err());
    }

    #[test]
    fn acp_and_codex_together_are_refused() {
        assert!(run(&["adroit-chat", "--acp", "codex"]).is_err());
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
    fn started_without_an_agent_it_opens_the_form_in_the_current_folder() {
        assert_eq!(
            run(&["adroit-chat", "--cwd", "../lib"]).unwrap(),
            Launch::Form(Defaults {
                agent: None,
                cwd: Some("/work/app/../lib".into()),
                command: None,
                resume: None,
            })
        );
    }

    #[test]
    fn the_settings_say_how_claude_runs_when_the_command_line_does_not() {
        let settings =
            serde_json::json!({ "claude": { "model": "sonnet", "permissionMode": "plan" } });
        let Launch::Chat { agent, .. } =
            run_with(&["adroit-chat", "claude", "--model", "opus"], &settings).unwrap()
        else {
            panic!("a chat")
        };
        let AgentSpec::Claude {
            model,
            permission_mode,
            ..
        } = agent
        else {
            panic!("claude")
        };
        assert_eq!(model.as_deref(), Some("opus"));
        assert_eq!(permission_mode.as_deref(), Some("plan"));
    }

    #[test]
    fn the_default_agent_runs_when_none_is_named() {
        let settings = serde_json::json!({ "defaultAgent": "claude" });
        let Launch::Chat { title, .. } = run_with(&["adroit-chat"], &settings).unwrap() else {
            panic!("a chat")
        };
        assert_eq!(title, "app — Claude Code");
    }

    #[test]
    fn started_from_finder_the_form_opens_on_the_default_agent_with_no_folder() {
        let settings = serde_json::json!({ "defaultAgent": "claude" });
        let launched = launch(
            [OsString::from("adroit-chat")],
            Path::new("/"),
            Vec::new(),
            &settings,
        );
        assert_eq!(
            launched.unwrap(),
            Launch::Form(Defaults {
                agent: Some("claude".into()),
                cwd: None,
                command: None,
                resume: None,
            })
        );
    }

    #[test]
    fn fork_continues_a_copy_of_the_session_resume_names() {
        for name in AGENTS {
            let Launch::Chat { agent, fork, .. } =
                run(&["adroit-chat", name, "--resume", "s1", "--fork"]).unwrap()
            else {
                panic!("a chat")
            };
            assert!(fork, "{name}");
            assert_eq!(
                agent,
                named(
                    name,
                    &Value::Null,
                    Some("s1".into()),
                    vec!["/bin/adroit-chat".into(), "--acp-permission-tool".into()]
                )
                .unwrap(),
                "{name}"
            );
        }
    }

    #[test]
    fn fork_without_a_session_to_continue_is_refused() {
        assert!(run(&["adroit-chat", "claude", "--fork"]).is_err());
        assert!(run(&["adroit-chat", "--acp", "--fork", "--", "agent"]).is_err());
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
