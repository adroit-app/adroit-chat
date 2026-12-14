//! The command line: which agent to run, and where.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use adroit_chat::AgentSpec;
use adroit_chat::agent::{Agent, Kind};
use clap::{CommandFactory, Parser, Subcommand};

use crate::link;
use crate::set_up::Start;

#[derive(Debug, Parser)]
#[command(
    name = "adroit-chat",
    version,
    about = "A chat window for a coding agent, in the current directory",
    after_help = "An agent set up in agents.toml runs by its id: adroit-chat <id> [--continue | --resume [<session>]] [--fork]"
)]
pub struct Cli {
    /// The directory the agent works in; the current one by default, the
    /// scratch folder when started from the Dock or Finder.
    #[arg(long, global = true)]
    pub cwd: Option<PathBuf>,
    /// Run an agent that speaks ACP itself: `--acp -- <command>…`.
    #[arg(long, requires = "command")]
    pub acp: bool,
    /// The command of the agent `--acp` runs.
    #[arg(last = true, requires = "acp")]
    pub command: Vec<String>,
    #[command(subcommand)]
    pub agent: Option<Named>,
}

/// Continuing a session, as every agent takes it.
#[derive(Debug, Default, clap::Args)]
pub struct Resuming {
    /// A session to continue; left bare, the start form lists the sessions in
    /// the folder to choose one.
    #[arg(long, num_args = 0..=1, default_missing_value = "", conflicts_with = "latest")]
    pub resume: Option<String>,
    /// Continue the session last active in the folder; a new one when there is none.
    #[arg(long = "continue", id = "latest")]
    pub latest: bool,
    /// Continue a copy of the session `--resume` or `--continue` names,
    /// leaving the session itself as it is.
    #[arg(long)]
    pub fork: bool,
}

/// What [`Resuming`] asks for, once it is known to make sense.
#[derive(Debug, Default, PartialEq)]
struct Asked {
    resume: Option<String>,
    latest: bool,
    pick: bool,
    fork: bool,
}

impl Resuming {
    fn asked(self) -> Result<Asked, clap::Error> {
        let pick = self.resume.as_deref() == Some("");
        let resume = self.resume.filter(|session| !session.is_empty());
        if self.fork && resume.is_none() && !self.latest {
            return Err(Cli::command().error(
                clap::error::ErrorKind::MissingRequiredArgument,
                "--fork needs the session to copy: --resume <session> or --continue",
            ));
        }
        Ok(Asked {
            resume,
            latest: self.latest,
            pick,
            fork: self.fork,
        })
    }
}

/// The agent the command line names: a kind by its name, with its options,
/// or an agent set up in `agents.toml` by its id.
#[derive(Debug, Subcommand)]
pub enum Named {
    /// The user's own Antigravity CLI; its model is chosen in the session.
    Antigravity {
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own Claude Code, signed in as it is.
    Claude {
        /// The model Claude Code uses; the agent set up as `claude` decides when left out.
        #[arg(long)]
        model: Option<String>,
        /// Claude Code's permission mode; Claude Code's settings decide when left out.
        #[arg(long)]
        permission_mode: Option<String>,
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own Codex, signed in as it is.
    Codex {
        /// The model Codex uses; its configuration decides when left out.
        #[arg(long)]
        model: Option<String>,
        /// A Codex thread to continue, as `--resume`.
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own Gemini CLI, signed in as it is or signing in in the window.
    Gemini {
        /// The model Gemini CLI uses; its settings decide when left out.
        #[arg(long)]
        model: Option<String>,
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own OpenCode, with its configuration; its model is chosen in the session.
    #[command(name = "opencode")]
    OpenCode {
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own Goose, with the provider it is configured with.
    Goose {
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own Qwen Code, signed in as it is.
    Qwen {
        /// The model Qwen Code uses; its settings decide when left out.
        #[arg(long)]
        model: Option<String>,
        #[command(flatten)]
        resuming: Resuming,
    },
    /// The user's own Pi, signed in to its providers as it is.
    Pi {
        /// The model Pi uses, as `pi --model` takes it; its settings decide when left out.
        #[arg(long)]
        model: Option<String>,
        #[command(flatten)]
        resuming: Resuming,
    },
}

/// The command line of an agent set up, its id taken out: `adroit-chat
/// <id> [--continue | --resume [<session>]] [--fork]`.
#[derive(Debug, Parser)]
#[command(name = "adroit-chat")]
struct SetUpCli {
    /// The directory the agent works in.
    #[arg(long)]
    cwd: Option<PathBuf>,
    #[command(flatten)]
    resuming: Resuming,
}

/// The kinds of agent the command line names by themselves, as subcommands.
const KINDS: &[&str] = &[
    "claude",
    "codex",
    "gemini",
    "opencode",
    "goose",
    "qwen",
    "pi",
    "antigravity",
];

/// Where in `args` (the program's name first) the agent is named by an id
/// that is not a kind's, and the id: the first word that is neither an
/// option nor the folder `--cwd` takes, before a `--`. Not a subcommand of
/// clap's: the `--acp` command after `--` keeps clap from taking an
/// external one.
fn set_up_id(args: &[OsString]) -> Option<(usize, String)> {
    let mut words = args.iter().enumerate().skip(1);
    while let Some((place, word)) = words.next() {
        match word.to_str()? {
            "--" => return None,
            "--cwd" => {
                words.next();
            }
            option if option.starts_with('-') => {}
            name if KINDS.contains(&name) || name == "help" => return None,
            id => return Some((place, id.to_string())),
        }
    }
    None
}

/// What the program does when started.
#[derive(Debug, PartialEq)]
pub enum Launch {
    /// A window with the agent's session in `cwd`, none for the scratch folder.
    Chat {
        agent: Box<AgentSpec>,
        cwd: Option<PathBuf>,
        title: String,
        /// Continue a copy of the session `agent` continues, leaving it as it is.
        fork: bool,
        /// Continue the session last active in `cwd`, which `agent` does not name yet.
        latest: bool,
    },
    /// Started with no agent from the Dock or Finder, or asked to choose a
    /// session: a window with the start form, these its defaults.
    Form(Defaults),
    /// Started with one of the app's links alone, as the system opens one.
    Link(String),
}

/// What the start form starts with: the agent, by its id, the folder and a
/// session, as far as the command line or the window it opens from says.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Defaults {
    pub agent: Option<String>,
    /// The folder; none for the scratch folder.
    pub cwd: Option<PathBuf>,
    /// A session to continue, which the form starts with when continuing it
    /// needs the user's word.
    pub resume: Option<String>,
    /// The form opens on the list of the sessions in the folder, to choose one.
    pub pick: bool,
}

/// The agent `name` names on the command line, as `start` sets it up: the
/// agent set up with that id, else the kind of that name as it runs by
/// itself. Pi runs by itself from here too, with the model its settings
/// choose, though the start forms offer it only once set up.
pub fn named(start: &Start, name: &str) -> Option<Agent> {
    crate::set_up::agents::named(start, name).or_else(|| {
        (name == "pi").then(|| Agent {
            id: name.into(),
            name: None,
            kind: Kind::Pi {
                model: String::new(),
            },
            defaults: BTreeMap::new(),
            program: None,
            args: Vec::new(),
            env: BTreeMap::new(),
        })
    })
}

/// The agent `name` names, continuing `resume`, with `helper` serving
/// Claude Code's permission prompt tool.
pub fn spec_of(
    start: &Start,
    name: &str,
    resume: Option<String>,
    helper: Vec<OsString>,
) -> Option<AgentSpec> {
    let mut spec = AgentSpec::new(named(start, name)?);
    spec.resume = resume;
    spec.permission_helper = helper;
    Some(spec)
}

/// Whether `agent`'s id names `agent` itself in `start`, so that a later
/// request can find it again by the id: not one `--acp` runs.
pub fn found_again(start: &Start, agent: &Agent) -> bool {
    named(start, &agent.id).as_ref() == Some(agent)
}

/// An agent that speaks ACP, run as `command` says.
fn acp(command: &[String]) -> AgentSpec {
    let program = command.first().cloned().unwrap_or_default();
    let name = Path::new(&program)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| program.clone());
    AgentSpec::new(Agent {
        id: "acp".into(),
        name: Some(name),
        kind: Kind::Acp {
            command: command.to_vec(),
        },
        defaults: BTreeMap::new(),
        program: None,
        args: Vec::new(),
        env: BTreeMap::new(),
    })
}

/// Whether `command` is a program on the `PATH`.
pub fn found(command: &str) -> bool {
    crate::set_up::agents::on_path(command, std::env::var_os("PATH").as_deref())
}

/// What to do for `args` (the program's name first), run from `here`, with
/// `helper` serving Claude Code's permission prompt tool, `start` setting
/// up the agents and the default agent, and `found`
/// telling which programs are on the `PATH`.
pub fn launch(
    args: impl IntoIterator<Item = OsString>,
    here: &Path,
    helper: Vec<OsString>,
    start: &Start,
    found: impl Fn(&str) -> bool,
) -> Result<Launch, clap::Error> {
    let args: Vec<OsString> = args.into_iter().collect();
    if let [_, arg] = args.as_slice()
        && let Some(arg) = arg.to_str()
        && link::is_link(arg)
    {
        return Ok(Launch::Link(arg.to_string()));
    }
    let folder = |cwd: &Option<PathBuf>| match cwd {
        Some(cwd) if cwd.is_absolute() => Some(cwd.clone()),
        Some(cwd) => Some(here.join(cwd)),
        // Started from the Dock or Finder the folder is the root, where no
        // one works: the session starts in the scratch folder.
        None if here == Path::new("/") => None,
        None => Some(here.to_path_buf()),
    };
    let unknown = |name: &str| {
        Cli::command().error(
            clap::error::ErrorKind::InvalidSubcommand,
            format!("no agent is set up as {name}, and no kind of agent is named so"),
        )
    };
    if let Some((place, id)) = set_up_id(&args) {
        let mut rest = args;
        rest.remove(place);
        let set_up = SetUpCli::try_parse_from(rest)?;
        let agent = crate::set_up::agents::named(start, &id)
            .filter(|agent| agent.id == id)
            .ok_or_else(|| unknown(&id))?;
        let mut spec = AgentSpec::new(agent);
        spec.permission_helper = helper;
        return Ok(launched(
            spec,
            folder(&set_up.cwd),
            set_up.resuming.asked()?,
        ));
    }
    let cli = Cli::try_parse_from(args)?;
    let cwd = folder(&cli.cwd);
    let kind = |name: &str, model: Option<String>, resuming: Resuming| {
        let asked = resuming.asked()?;
        let mut spec = spec_of(start, name, None, helper.clone()).ok_or_else(|| unknown(name))?;
        spec.model = model;
        Ok::<_, clap::Error>((spec, asked))
    };
    let (agent, asked) = match (cli.acp, cli.agent) {
        (true, Some(_)) => {
            return Err(Cli::command().error(
                clap::error::ErrorKind::ArgumentConflict,
                "name an agent or `--acp -- <command>`, not both",
            ));
        }
        (true, None) => (acp(&cli.command), Asked::default()),
        (
            false,
            Some(Named::Claude {
                model,
                permission_mode,
                resuming,
            }),
        ) => {
            let (mut spec, asked) = kind("claude", model, resuming)?;
            spec.permission_mode = permission_mode;
            (spec, asked)
        }
        (false, Some(Named::Codex { model, resuming })) => kind("codex", model, resuming)?,
        (false, Some(Named::Gemini { model, resuming })) => kind("gemini", model, resuming)?,
        (false, Some(Named::OpenCode { resuming })) => kind("opencode", None, resuming)?,
        (false, Some(Named::Antigravity { resuming })) => kind("antigravity", None, resuming)?,
        (false, Some(Named::Goose { resuming })) => kind("goose", None, resuming)?,
        (false, Some(Named::Qwen { model, resuming })) => kind("qwen", model, resuming)?,
        (false, Some(Named::Pi { model, resuming })) => kind("pi", model, resuming)?,
        (false, None) => {
            let agent = cwd
                .as_ref()
                .and_then(|_| crate::set_up::agents::default_agent(start, &found));
            match agent {
                Some(agent) => {
                    let mut spec = AgentSpec::new(agent);
                    spec.permission_helper = helper.clone();
                    (spec, Asked::default())
                }
                None => {
                    return Ok(Launch::Form(Defaults {
                        agent: start.default_agent.clone(),
                        cwd,
                        resume: None,
                        pick: false,
                    }));
                }
            }
        }
    };
    Ok(launched(agent, cwd, asked))
}

/// What `agent` is asked to do in `cwd`, none for the scratch folder: open
/// a session, or the start form listing its sessions there.
fn launched(mut agent: AgentSpec, cwd: Option<PathBuf>, asked: Asked) -> Launch {
    if asked.pick {
        return Launch::Form(Defaults {
            agent: Some(agent.agent.id.clone()),
            cwd,
            resume: None,
            pick: true,
        });
    }
    agent.resume = asked.resume;
    let title = title(cwd.as_deref(), &agent);
    Launch::Chat {
        agent: Box::new(agent),
        cwd,
        title,
        fork: asked.fork,
        latest: asked.latest,
    }
}

/// The window's title: the folder, none for the scratch folder, then the agent.
pub fn title(cwd: Option<&Path>, agent: &AgentSpec) -> String {
    let folder = match cwd {
        None => "Scratch".to_string(),
        Some(cwd) => cwd
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| cwd.display().to_string()),
    };
    format!("{folder} — {}", agent.label())
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use serde_json::json;

    fn helper() -> Vec<OsString> {
        vec!["/bin/adroit-chat".into(), "--acp-permission-tool".into()]
    }

    fn start(file: serde_json::Value) -> Start {
        serde_json::from_value(file).unwrap()
    }

    fn run(args: &[&str]) -> Result<Launch, clap::Error> {
        run_with(args, &Start::default())
    }

    fn run_with(args: &[&str], start: &Start) -> Result<Launch, clap::Error> {
        launch(
            args.iter().map(OsString::from),
            Path::new("/work/app"),
            helper(),
            start,
            |_| true,
        )
    }

    fn chat(launched: Launch) -> (AgentSpec, String, bool) {
        match launched {
            Launch::Chat {
                agent, title, fork, ..
            } => (*agent, title, fork),
            other => panic!("a chat, not {other:?}"),
        }
    }

    #[test]
    fn claude_runs_in_the_current_directory_with_its_model_and_session() {
        let launched = run(&["adroit-chat", "claude", "--model", "opus", "--resume", "s1"]);
        let Launch::Chat {
            agent,
            cwd,
            title,
            fork,
            latest,
        } = launched.unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(agent.agent, Agent::by_itself("claude").unwrap());
        assert_eq!(agent.model.as_deref(), Some("opus"));
        assert_eq!(agent.resume.as_deref(), Some("s1"));
        assert_eq!(agent.permission_helper, helper());
        assert_eq!(cwd, Some(PathBuf::from("/work/app")));
        assert_eq!(title, "app — Claude Code");
        assert!(!fork);
        assert!(!latest);
    }

    #[test]
    fn an_agent_set_up_runs_by_its_id_as_it_is_set_up() {
        let start = start(json!({ "agents": [
            { "id": "claude-work", "name": "Claude (work)", "kind": "claude", "configDir": "/c" }
        ] }));
        let (agent, title, fork) = chat(
            run_with(
                &["adroit-chat", "claude-work", "--resume", "s1", "--fork"],
                &start,
            )
            .unwrap(),
        );
        assert_eq!(agent.agent, start.agents[0]);
        assert_eq!(agent.resume.as_deref(), Some("s1"));
        assert_eq!(agent.permission_helper, helper());
        assert_eq!(title, "app — Claude (work)");
        assert!(fork);
    }

    #[test]
    fn an_agent_set_up_is_named_wherever_cwd_is_and_never_after_a_double_dash() {
        let start = start(json!({ "agents": [{ "id": "work", "kind": "goose" }] }));
        for args in [
            ["adroit-chat", "--cwd", "/x", "work"],
            ["adroit-chat", "work", "--cwd", "/x"],
        ] {
            let Launch::Chat { agent, cwd, .. } = run_with(&args, &start).unwrap() else {
                panic!("a chat")
            };
            assert_eq!(
                (agent.agent.id.as_str(), cwd),
                ("work", Some(PathBuf::from("/x")))
            );
        }
        let (acp, ..) = chat(run_with(&["adroit-chat", "--acp", "--", "work"], &start).unwrap());
        assert_eq!(acp.agent.id, "acp");
    }

    #[test]
    fn only_an_agent_its_id_names_again_is_found_again_by_it() {
        let start =
            start(json!({ "agents": [{ "id": "acp", "kind": "acp", "command": ["set-up"] }] }));
        let named = |args: &[&str]| chat(run_with(args, &start).unwrap()).0.agent;
        assert!(found_again(&start, &named(&["adroit-chat", "acp"])));
        assert!(found_again(&start, &named(&["adroit-chat", "claude"])));
        assert!(!found_again(
            &start,
            &named(&["adroit-chat", "--acp", "--", "other"])
        ));
        assert!(!found_again(
            &Start::default(),
            &named(&["adroit-chat", "--acp", "--", "set-up"])
        ));
    }

    #[test]
    fn a_kind_s_name_runs_the_agent_set_up_with_that_id_before_the_kind_by_itself() {
        let start = start(json!({ "agents": [
            { "id": "codex", "kind": "codex", "home": "/h" }
        ] }));
        let (agent, ..) =
            chat(run_with(&["adroit-chat", "codex", "--model", "o4"], &start).unwrap());
        assert_eq!(agent.agent, start.agents[0]);
        assert_eq!(agent.model.as_deref(), Some("o4"));
        let (gemini, ..) = chat(run_with(&["adroit-chat", "gemini"], &start).unwrap());
        assert_eq!(gemini.agent, Agent::by_itself("gemini").unwrap());
    }

    #[test]
    fn a_name_neither_set_up_nor_a_kind_is_refused() {
        assert!(run(&["adroit-chat", "aider"]).is_err());
        let start = start(json!({ "agents": [{ "id": "work", "kind": "goose" }] }));
        assert!(run_with(&["adroit-chat", "work", "--model", "x"], &start).is_err());
        assert!(run_with(&["adroit-chat", "work", "--fork"], &start).is_err());
    }

    #[test]
    fn each_kind_runs_by_its_name_with_its_options() {
        for name in KINDS {
            let (agent, title, fork) =
                chat(run(&["adroit-chat", name, "--resume", "s1", "--fork"]).unwrap());
            assert_eq!(agent.agent.id, *name);
            assert_eq!(agent.agent.kind.name(), *name);
            assert_eq!(agent.resume.as_deref(), Some("s1"), "{name}");
            assert!(fork, "{name}");
            assert!(title.starts_with("app — "), "{title}");
        }
        let (pi, ..) = chat(run(&["adroit-chat", "pi", "--model", "sonnet:high"]).unwrap());
        assert_eq!(pi.model().as_deref(), Some("sonnet:high"));
        assert_eq!(pi.label(), "Pi");
        assert!(run(&["adroit-chat", "goose", "--model", "x"]).is_err());
    }

    #[test]
    fn the_default_agent_runs_when_none_is_named() {
        let start = start(json!({
            "agents": [{ "id": "a", "kind": "goose" }, { "id": "b", "kind": "codex", "name": "B" }],
            "defaultAgent": "b"
        }));
        let (agent, title, _) = chat(run_with(&["adroit-chat"], &start).unwrap());
        assert_eq!(agent.agent.id, "b");
        assert_eq!(title, "app — B");
    }

    #[test]
    fn with_nothing_set_up_the_first_kind_found_runs_and_with_none_found_the_form_opens() {
        let launched = launch(
            [OsString::from("adroit-chat")],
            Path::new("/work/app"),
            Vec::new(),
            &Start::default(),
            |command| command == "codex",
        );
        assert_eq!(chat(launched.unwrap()).0.agent.id, "codex");
        let nothing = launch(
            [OsString::from("adroit-chat")],
            Path::new("/work/app"),
            Vec::new(),
            &Start::default(),
            |_| false,
        );
        assert!(matches!(nothing.unwrap(), Launch::Form(_)));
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
    fn an_acp_agent_is_the_command_after_a_double_dash_named_by_its_program() {
        let (agent, title, _) = chat(
            run(&[
                "adroit-chat",
                "--acp",
                "--",
                "/usr/bin/gemini",
                "--experimental-acp",
            ])
            .unwrap(),
        );
        assert_eq!(
            agent.agent.kind,
            Kind::Acp {
                command: vec!["/usr/bin/gemini".into(), "--experimental-acp".into()]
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
        assert_eq!(cwd.as_deref(), Some(Path::new("/work/app/../lib")));
        let Launch::Chat { cwd, .. } = run(&["adroit-chat", "--cwd", "/x", "claude"]).unwrap()
        else {
            panic!("a chat")
        };
        assert_eq!(cwd.as_deref(), Some(Path::new("/x")));
    }

    #[test]
    fn started_from_finder_the_form_opens_on_the_default_agent_with_no_folder() {
        let start =
            start(json!({ "agents": [{ "id": "w", "kind": "goose" }], "defaultAgent": "w" }));
        let launched = launch(
            [OsString::from("adroit-chat")],
            Path::new("/"),
            Vec::new(),
            &start,
            |_| true,
        );
        assert_eq!(
            launched.unwrap(),
            Launch::Form(Defaults {
                agent: Some("w".into()),
                cwd: None,
                resume: None,
                pick: false,
            })
        );
    }

    fn from_the_dock(args: &[&str], start: &Start) -> Launch {
        launch(
            args.iter().map(OsString::from),
            Path::new("/"),
            Vec::new(),
            start,
            |_| true,
        )
        .unwrap()
    }

    #[test]
    fn an_agent_named_from_the_dock_starts_in_the_scratch_folder() {
        let start = start(json!({ "agents": [{ "id": "work", "kind": "goose" }] }));
        for args in [["adroit-chat", "claude"], ["adroit-chat", "work"]] {
            let Launch::Chat { cwd, title, .. } = from_the_dock(&args, &start) else {
                panic!("a chat")
            };
            assert_eq!(cwd, None);
            assert!(title.starts_with("Scratch — "), "{title}");
        }
        let Launch::Chat { cwd, .. } =
            from_the_dock(&["adroit-chat", "claude", "--cwd", "/w"], &start)
        else {
            panic!("a chat")
        };
        assert_eq!(cwd, Some(PathBuf::from("/w")));
    }

    #[test]
    fn continue_asks_for_the_session_last_active_in_the_folder() {
        let start = start(json!({ "agents": [{ "id": "work", "kind": "goose" }] }));
        for args in [
            ["adroit-chat", "claude", "--continue"],
            ["adroit-chat", "work", "--continue"],
        ] {
            let (agent, ..) = chat(run_with(&args, &start).unwrap());
            assert_eq!(agent.resume, None);
            let Launch::Chat { latest, fork, .. } = run_with(&args, &start).unwrap() else {
                panic!("a chat")
            };
            assert!(latest);
            assert!(!fork);
        }
        let (_, _, fork) = chat(run(&["adroit-chat", "codex", "--continue", "--fork"]).unwrap());
        assert!(fork);
        assert!(run(&["adroit-chat", "codex", "--continue", "--resume", "s1"]).is_err());
    }

    #[test]
    fn resume_left_bare_opens_the_form_on_the_sessions_in_the_folder() {
        let start = start(json!({ "agents": [{ "id": "work", "kind": "goose" }] }));
        assert_eq!(
            run_with(&["adroit-chat", "work", "--resume"], &start).unwrap(),
            Launch::Form(Defaults {
                agent: Some("work".into()),
                cwd: Some("/work/app".into()),
                resume: None,
                pick: true,
            })
        );
        assert_eq!(
            from_the_dock(&["adroit-chat", "claude", "--resume"], &start),
            Launch::Form(Defaults {
                agent: Some("claude".into()),
                cwd: None,
                resume: None,
                pick: true,
            })
        );
        assert!(run(&["adroit-chat", "claude", "--resume", "--fork"]).is_err());
    }

    #[test]
    fn fork_without_a_session_to_continue_is_refused() {
        assert!(run(&["adroit-chat", "claude", "--fork"]).is_err());
        assert!(run(&["adroit-chat", "--acp", "--fork", "--", "agent"]).is_err());
    }

    #[test]
    fn acp_without_a_command_or_with_an_agent_named_is_refused() {
        assert!(run(&["adroit-chat", "--acp"]).is_err());
        assert!(run(&["adroit-chat", "--acp", "claude"]).is_err());
        assert!(run(&["adroit-chat", "--acp", "codex"]).is_err());
    }
}
