//! Which agent the Chat talks to, and starting it.

use std::ffi::OsString;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::time::Duration;

use acp_adapter::Backend;
use acp_adapter::acp::schema::ProtocolVersion;
use acp_adapter::acp::v1::schema::{InitializeRequest, ListSessionsRequest, SessionInfo};
use acp_adapter::acp::{Client, ConnectTo};
use acp_adapter::adapter::ListQuery;
use acp_adapter::claude::{self, ClaudeConfig};
use acp_adapter::codex::{self, CodexConfig};
use acp_adapter::gemini::{self, GeminiConfig};
use acp_adapter::goose::{self, GooseConfig};
use acp_adapter::opencode::{self, OpenCodeConfig};
use acp_adapter::pi::{self, PiConfig};
use acp_adapter::qwen;
use acp_adapter::wrap::{self, WrapConfig};
use serde::Serialize;

use crate::chat::Chat;
use crate::terminal::Invocation;

/// How long an ACP agent is given to start and list its sessions.
const LISTING: Duration = Duration::from_secs(20);

/// A session an agent has a history of, as offered to continue.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PastSession {
    pub id: String,
    pub title: Option<String>,
    /// When it last changed, in RFC 3339.
    pub updated_at: Option<String>,
}

impl From<SessionInfo> for PastSession {
    fn from(info: SessionInfo) -> Self {
        Self {
            id: info.session_id.0.to_string(),
            title: info.title,
            updated_at: info.updated_at,
        }
    }
}

/// A folder an agent has sessions in.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionFolder {
    pub cwd: PathBuf,
    /// When its most recent session last changed, in RFC 3339.
    pub updated_at: Option<String>,
}

/// The folders `sessions` ran in, each once, in the order their first
/// session comes: sessions are listed most recent first.
fn folders_of(sessions: Vec<SessionInfo>) -> Vec<SessionFolder> {
    let mut folders: Vec<SessionFolder> = Vec::new();
    for session in sessions {
        if !folders.iter().any(|folder| folder.cwd == session.cwd) {
            folders.push(SessionFolder {
                cwd: session.cwd,
                updated_at: session.updated_at,
            });
        }
    }
    folders
}

/// The sessions an agent offers to continue in a folder, most recent first.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionList {
    pub sessions: Vec<PastSession>,
    /// The agent forks a session (`session/fork`): [`AgentSpec::fork`] can
    /// continue a copy of one, leaving it as it is.
    pub forks: bool,
}

/// What an agent listed of its sessions, and whether it forks them.
struct Listed {
    sessions: Vec<SessionInfo>,
    forks: bool,
}

/// The first page of the sessions `backend` lists in `cwd`, or in every
/// folder without one; none when it keeps none.
async fn listed_by(
    backend: &impl Backend,
    cwd: Option<PathBuf>,
) -> Result<Listed, acp_adapter::acp::Error> {
    let info = backend.info();
    let sessions = if info.list_sessions {
        let query = ListQuery { cwd, cursor: None };
        backend.list_sessions(query).await?.sessions
    } else {
        Vec::new()
    };
    Ok(Listed {
        sessions,
        forks: info.fork_session,
    })
}

/// The first page of the sessions `agent` lists over ACP in `cwd`, or in
/// every folder without one; none when it does not advertise `session/list`.
async fn listed_over_acp(
    agent: impl ConnectTo<Client> + 'static,
    cwd: Option<PathBuf>,
) -> Result<Listed, acp_adapter::acp::Error> {
    let listing = Client.v1().connect_with(agent, async move |cx| {
        let init = cx
            .send_request(InitializeRequest::new(ProtocolVersion::V1))
            .block_task()
            .await?;
        let capabilities = &init.agent_capabilities.session_capabilities;
        let forks = capabilities.fork.is_some();
        if capabilities.list.is_none() {
            return Ok(Listed {
                sessions: Vec::new(),
                forks,
            });
        }
        let mut request = ListSessionsRequest::new();
        if let Some(cwd) = cwd {
            request = request.cwd(cwd);
        }
        let listed = cx.send_request(request).block_task().await?;
        Ok(Listed {
            sessions: listed.sessions,
            forks,
        })
    });
    tokio::time::timeout(LISTING, listing).await.map_err(|_| {
        acp_adapter::acp::Error::internal_error().data("the agent did not list its sessions")
    })?
}

/// An agent acp-adapter starts once before it serves, to learn what the
/// agent advertises: connected once that start is done.
struct Launching<F>(F);

impl<F, A> ConnectTo<Client> for Launching<F>
where
    F: Future<Output = Result<A, acp_adapter::acp::Error>> + Send + 'static,
    A: ConnectTo<Client>,
{
    async fn connect_to(
        self,
        client: impl ConnectTo<acp_adapter::acp::Agent>,
    ) -> Result<(), acp_adapter::acp::Error> {
        self.0.await?.connect_to(client).await
    }
}

/// Opens a session in `cwd` with the agent `make` gives, continuing `resume`
/// when given, so its history is in the transcript: a copy of it, with
/// `fork`.
fn open<A, F>(make: F, cwd: PathBuf, resume: Option<String>, fork: bool) -> std::io::Result<Chat>
where
    A: ConnectTo<Client> + Send + 'static,
    F: Fn() -> A + Send + 'static,
{
    match resume {
        Some(id) if fork => Chat::fork_v2(make, cwd, id),
        Some(id) => Chat::resume_v2(make, cwd, id),
        None => Chat::start_v2(make, cwd),
    }
}

/// The arguments that give an agent that takes `--model` its model.
fn model_args(model: Option<String>) -> Vec<OsString> {
    model
        .into_iter()
        .flat_map(|model| ["--model".into(), model.into()])
        .collect()
}

fn gemini_config(model: Option<String>) -> GeminiConfig {
    let mut config = GeminiConfig::new();
    config.args = model_args(model);
    config
}

fn goose_config() -> GooseConfig {
    let mut config = GooseConfig::new();
    config.login_methods = goose::auth::login_methods(&[GOOSE_LOGIN.into()]);
    config
}

fn qwen_config(model: Option<String>) -> WrapConfig {
    let mut config = qwen::config(model_args(model));
    config.login_prefix = Some(vec![QWEN_LOGIN.into()]);
    config
}

fn pi_config(model: Option<String>) -> PiConfig {
    let mut config = PiConfig::new();
    config.model = model;
    config
}

/// The argument after which a program embedding the Chat serves Claude
/// Code's permission prompt tool; see [`serve_permission_tool`].
pub const PERMISSION_TOOL: &str = "--acp-permission-tool";

/// The argument after which this program runs Claude Code's own login, as
/// the terminal sign-in methods it offers start it; see [`run_claude_login`].
pub const CLAUDE_LOGIN: &str = "--acp-claude-login";

/// The argument after which this program runs Codex's own login, as the
/// terminal sign-in methods it offers for Codex start it; see
/// [`run_codex_login`].
pub const CODEX_LOGIN: &str = "--acp-codex-login";

/// The argument after which this program sets Goose up (`goose
/// configure`), as Goose's terminal sign-in method starts it; see
/// [`run_goose_login`].
pub const GOOSE_LOGIN: &str = "--acp-goose-login";

/// The argument after which this program runs one of Qwen Code's terminal
/// sign-ins, named by the `--login=<id>` after it; see [`run_qwen_login`].
pub const QWEN_LOGIN: &str = "--acp-qwen-login";

/// An agent the Chat can run.
#[derive(Clone, Debug, PartialEq)]
pub enum AgentSpec {
    /// The user's own Claude Code, through acp-adapter in-process.
    Claude {
        model: Option<String>,
        /// Claude Code's `--permission-mode`; its own settings decide without one.
        permission_mode: Option<String>,
        resume: Option<String>,
        /// The program and arguments Claude Code starts as its permission
        /// prompt tool; [`permission_helper`] for this program.
        permission_helper: Vec<OsString>,
    },
    /// The user's own Codex, through acp-adapter in-process.
    Codex {
        model: Option<String>,
        /// A Codex thread to continue.
        resume: Option<String>,
    },
    /// The user's own Gemini CLI in its ACP mode, through acp-adapter
    /// in-process.
    Gemini {
        model: Option<String>,
        resume: Option<String>,
    },
    /// The user's own OpenCode (`opencode acp`), through acp-adapter
    /// in-process; its model is chosen in the session.
    OpenCode { resume: Option<String> },
    /// The user's own Goose (`goose acp`), through acp-adapter in-process;
    /// its provider and model are Goose's own configuration.
    Goose { resume: Option<String> },
    /// The user's own Qwen Code in its ACP mode, through acp-adapter in-process.
    Qwen {
        model: Option<String>,
        resume: Option<String>,
    },
    /// The user's own Pi in its RPC mode, through acp-adapter in-process.
    Pi {
        model: Option<String>,
        resume: Option<String>,
    },
    /// A program that speaks ACP itself, passed through acp-adapter.
    Acp { program: String, args: Vec<String> },
}

impl AgentSpec {
    /// How the window names the agent.
    pub fn label(&self) -> String {
        match self {
            Self::Claude { .. } => "Claude Code".into(),
            Self::Codex { .. } => "Codex".into(),
            Self::Gemini { .. } => "Gemini CLI".into(),
            Self::OpenCode { .. } => "OpenCode".into(),
            Self::Goose { .. } => "Goose".into(),
            Self::Qwen { .. } => "Qwen Code".into(),
            Self::Pi { .. } => "Pi".into(),
            Self::Acp { program, .. } => std::path::Path::new(program)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| program.clone()),
        }
    }

    /// The command the agent's terminal sign-in methods run again: a program
    /// with the arguments it was started with, or this program for an agent
    /// run in-process, whose methods' arguments say what to run.
    pub fn terminal_invocation(&self) -> std::io::Result<Invocation> {
        Ok(match self {
            Self::Claude { .. }
            | Self::Codex { .. }
            | Self::Gemini { .. }
            | Self::OpenCode { .. }
            | Self::Goose { .. }
            | Self::Qwen { .. }
            | Self::Pi { .. } => Invocation {
                program: std::env::current_exe()?,
                args: Vec::new(),
            },
            Self::Acp { program, args } => Invocation {
                program: program.into(),
                args: args.clone(),
            },
        })
    }

    /// The sessions the agent has a history of in `cwd`, most recent first,
    /// without opening one; none for an agent that does not list them.
    pub async fn sessions(
        &self,
        cwd: impl Into<PathBuf>,
    ) -> Result<Vec<PastSession>, acp_adapter::acp::Error> {
        Ok(self.session_list(cwd).await?.sessions)
    }

    /// As [`AgentSpec::sessions`], with whether the agent forks them.
    pub async fn session_list(
        &self,
        cwd: impl Into<PathBuf>,
    ) -> Result<SessionList, acp_adapter::acp::Error> {
        let listed = self.listed(Some(cwd.into())).await?;
        Ok(SessionList {
            sessions: listed.sessions.into_iter().map(PastSession::from).collect(),
            forks: listed.forks,
        })
    }

    /// The folders the agent has sessions in, most recently used first;
    /// none for an agent that does not list its sessions without a folder.
    pub async fn session_folders(&self) -> Result<Vec<SessionFolder>, acp_adapter::acp::Error> {
        Ok(folders_of(self.listed(None).await?.sessions))
    }

    async fn listed(&self, cwd: Option<PathBuf>) -> Result<Listed, acp_adapter::acp::Error> {
        match self {
            Self::Claude { .. } => {
                // The permission tool serves sessions; a listing starts none.
                listed_by(
                    &claude::ClaudeBackend::new(ClaudeConfig::new(Vec::new())),
                    cwd,
                )
                .await
            }
            Self::Codex { .. } => {
                listed_by(&codex::CodexBackend::new(CodexConfig::new()), cwd).await
            }
            // Gemini CLI keeps no list of its sessions, so it is not started to say so.
            Self::Gemini { .. } => Ok(Listed {
                sessions: Vec::new(),
                forks: false,
            }),
            Self::OpenCode { .. } => {
                listed_over_acp(Launching(opencode::adapter(OpenCodeConfig::default())), cwd).await
            }
            Self::Goose { .. } => {
                listed_over_acp(Launching(goose::adapter(goose_config())), cwd).await
            }
            Self::Qwen { .. } => {
                listed_over_acp(Launching(qwen::adapter(qwen_config(None))), cwd).await
            }
            Self::Pi { .. } => listed_by(&pi::PiBackend::new(PiConfig::new()), cwd).await,
            Self::Acp { program, args } => {
                listed_over_acp(acp_adapter::wrap::wrap(program, args.clone()), cwd).await
            }
        }
    }

    /// Starts the agent with a session in `cwd`.
    pub fn start(self, cwd: PathBuf) -> std::io::Result<Chat> {
        self.launch(cwd, false)
    }

    /// As [`AgentSpec::start`], continuing a copy of the session the agent
    /// is to continue (`session/fork`), which is left as it is; a new
    /// session for an agent that continues none.
    pub fn fork(self, cwd: PathBuf) -> std::io::Result<Chat> {
        self.launch(cwd, true)
    }

    fn launch(self, cwd: PathBuf, fork: bool) -> std::io::Result<Chat> {
        let invocation = self.terminal_invocation()?;
        let chat = match self {
            Self::Claude {
                model,
                permission_mode,
                resume,
                permission_helper,
            } => {
                let mut config = ClaudeConfig::new(permission_helper);
                config.model = model;
                config.permission_mode = permission_mode;
                config.login_methods = claude::auth::login_methods(&[CLAUDE_LOGIN.into()]);
                open(move || claude::adapter(config.clone()), cwd, resume, fork)?
            }
            Self::Codex { model, resume } => {
                let mut config = CodexConfig::new();
                config.model = model;
                config.login_methods = codex::auth::login_methods(&[CODEX_LOGIN.into()]);
                open(move || codex::adapter(config.clone()), cwd, resume, fork)?
            }
            Self::Gemini { model, resume } => {
                let config = gemini_config(model);
                open(
                    move || Launching(gemini::adapter(config.clone())),
                    cwd,
                    resume,
                    fork,
                )?
            }
            Self::OpenCode { resume } => {
                let config = OpenCodeConfig::default();
                open(
                    move || Launching(opencode::adapter(config.clone())),
                    cwd,
                    resume,
                    fork,
                )?
            }
            Self::Goose { resume } => {
                let config = goose_config();
                open(
                    move || Launching(goose::adapter(config.clone())),
                    cwd,
                    resume,
                    fork,
                )?
            }
            Self::Qwen { model, resume } => {
                let config = qwen_config(model);
                open(
                    move || Launching(qwen::adapter(config.clone())),
                    cwd,
                    resume,
                    fork,
                )?
            }
            Self::Pi { model, resume } => {
                let config = pi_config(model);
                open(move || pi::adapter(config.clone()), cwd, resume, fork)?
            }
            Self::Acp { program, args } => {
                // A wrapped agent is passed through as it is: v2 when it speaks it,
                // otherwise v1 without acp-adapter's queue.
                Chat::start_v2(
                    move || acp_adapter::wrap::wrap(program.clone(), args.clone()),
                    cwd,
                )?
            }
        };
        Ok(chat.with_terminal_invocation(invocation))
    }
}

/// When `args` (the program's own, its name first) start it as a terminal
/// sign-in method for Claude Code, runs `claude auth login` in this terminal
/// and returns its exit code. A program embedding the Chat calls this first
/// thing in `main`, beside [`serve_permission_tool`].
pub fn run_claude_login(args: &[OsString]) -> std::io::Result<Option<i32>> {
    if args.get(1).and_then(|a| a.to_str()) != Some(CLAUDE_LOGIN) {
        return Ok(None);
    }
    let console = args.iter().any(|a| a == "--console");
    let (program, login) = claude::auth::login_command(std::path::Path::new("claude"), console);
    let status = std::process::Command::new(program).args(login).status()?;
    Ok(Some(status.code().unwrap_or(1)))
}

/// When `args` (the program's own, its name first) start it as a terminal
/// sign-in method for Codex, runs `codex login` in this terminal and returns
/// its exit code. A program embedding the Chat calls this first thing in
/// `main`, beside [`run_claude_login`].
pub fn run_codex_login(args: &[OsString]) -> std::io::Result<Option<i32>> {
    let Some((program, login)) = codex_login(args) else {
        return Ok(None);
    };
    let status = std::process::Command::new(program).args(login).status()?;
    Ok(Some(status.code().unwrap_or(1)))
}

/// The login [`run_codex_login`] runs for `args`; none when they are not a
/// Codex sign-in method's.
fn codex_login(args: &[OsString]) -> Option<(PathBuf, Vec<String>)> {
    if args.get(1).and_then(|a| a.to_str()) != Some(CODEX_LOGIN) {
        return None;
    }
    let device = args.iter().any(|a| a == "--device-auth");
    Some(codex::auth::login_command(
        std::path::Path::new("codex"),
        device,
    ))
}

/// When `args` (the program's own, its name first) start it as Goose's
/// terminal sign-in method, runs `goose configure` in this terminal and
/// returns its exit code. A program embedding the Chat calls this first
/// thing in `main`, beside [`run_claude_login`].
pub fn run_goose_login(args: &[OsString]) -> std::io::Result<Option<i32>> {
    let Some((program, setup)) = goose_login(args) else {
        return Ok(None);
    };
    let status = std::process::Command::new(program).args(setup).status()?;
    Ok(Some(status.code().unwrap_or(1)))
}

/// The setup [`run_goose_login`] runs for `args`; none when they are not
/// Goose's sign-in method's.
fn goose_login(args: &[OsString]) -> Option<(PathBuf, Vec<String>)> {
    if args.get(1).and_then(|a| a.to_str()) != Some(GOOSE_LOGIN) {
        return None;
    }
    Some(goose::auth::login_command(Path::new("goose")))
}

/// When `args` (the program's own, its name first) start it as one of Qwen
/// Code's terminal sign-in methods, runs that sign-in, as Qwen Code
/// describes it, in this terminal and returns its exit code. A program
/// embedding the Chat calls this first thing in `main`, beside
/// [`run_claude_login`].
pub fn run_qwen_login(args: &[OsString]) -> std::io::Result<Option<i32>> {
    let Some(method) = qwen_login(args) else {
        return Ok(None);
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    // Qwen Code is started once to read the method's command.
    let login = runtime
        .block_on(wrap::login_command(&qwen_config(None), &method))
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    let status = std::process::Command::new(login.program)
        .args(login.args)
        .envs(login.env)
        .status()?;
    Ok(Some(status.code().unwrap_or(1)))
}

/// The id of the Qwen Code sign-in method `args` start this program for;
/// none when they are not a Qwen Code sign-in method's.
fn qwen_login(args: &[OsString]) -> Option<String> {
    if args.get(1).and_then(|a| a.to_str()) != Some(QWEN_LOGIN) {
        return None;
    }
    args[2..]
        .iter()
        .find_map(|a| a.to_str()?.strip_prefix("--login="))
        .map(str::to_string)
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
    fn a_program_s_sign_in_runs_it_again_with_the_arguments_it_was_started_with() {
        let spec = AgentSpec::Acp {
            program: "/usr/bin/node".into(),
            args: vec!["/opt/agent.js".into(), "--acp".into()],
        };
        assert_eq!(
            spec.terminal_invocation().unwrap(),
            Invocation {
                program: "/usr/bin/node".into(),
                args: vec!["/opt/agent.js".into(), "--acp".into()],
            }
        );
    }

    #[test]
    fn an_in_process_agent_s_sign_in_runs_this_program_with_the_method_s_arguments_alone() {
        let spec = AgentSpec::Codex {
            model: None,
            resume: None,
        };
        assert_eq!(
            spec.terminal_invocation().unwrap(),
            Invocation {
                program: std::env::current_exe().unwrap(),
                args: vec![],
            }
        );
    }

    #[test]
    fn a_program_started_otherwise_runs_no_login() {
        let args: Vec<OsString> = vec!["adroit-chat".into(), "claude".into()];
        assert_eq!(run_claude_login(&args).unwrap(), None);
    }

    #[test]
    fn claude_s_login_methods_start_this_program_with_the_login_marker() {
        let methods = claude::auth::login_methods(&[CLAUDE_LOGIN.into()]);
        let json = serde_json::to_value(&methods).unwrap();
        assert_eq!(json[0]["args"][0], CLAUDE_LOGIN);
    }

    #[test]
    fn codex_is_named_codex() {
        let spec = AgentSpec::Codex {
            model: None,
            resume: None,
        };
        assert_eq!(spec.label(), "Codex");
    }

    #[test]
    fn a_program_started_otherwise_runs_no_codex_login() {
        let args: Vec<OsString> = vec!["adroit-chat".into(), "codex".into()];
        assert_eq!(run_codex_login(&args).unwrap(), None);
    }

    #[test]
    fn codex_s_login_methods_start_this_program_with_the_codex_login_marker() {
        let methods = codex::auth::login_methods(&[CODEX_LOGIN.into()]);
        let json = serde_json::to_value(&methods).unwrap();
        assert_eq!(json[0]["args"][0], CODEX_LOGIN);
        assert_eq!(json[1]["args"][0], CODEX_LOGIN);
        assert_ne!(CODEX_LOGIN, CLAUDE_LOGIN);
    }

    #[test]
    fn codex_s_login_runs_codex_login_and_by_device_code_when_asked() {
        let browser: Vec<OsString> =
            vec!["adroit-chat".into(), CODEX_LOGIN.into(), "--login".into()];
        assert_eq!(
            codex_login(&browser),
            Some(("codex".into(), vec!["login".into()]))
        );
        let device: Vec<OsString> = vec![
            "adroit-chat".into(),
            CODEX_LOGIN.into(),
            "--login".into(),
            "--device-auth".into(),
        ];
        assert_eq!(
            codex_login(&device),
            Some(("codex".into(), vec!["login".into(), "--device-auth".into()]))
        );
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

    /// An ACP agent that has one session in `/work`, and lists it when
    /// `lists` says it can, and forks sessions when `forks` says it does.
    struct Listing {
        lists: bool,
        forks: bool,
    }

    impl acp_adapter::Backend for Listing {
        fn info(&self) -> acp_adapter::adapter::AgentInfo {
            acp_adapter::adapter::AgentInfo {
                name: "listing".into(),
                title: None,
                version: "0".into(),
                load_session: true,
                image: false,
                embedded_context: false,
                auth_methods: Vec::new(),
                logout: false,
                list_sessions: self.lists,
                set_title: false,
                fork_session: self.forks,
            }
        }

        fn list_sessions(
            &self,
            query: acp_adapter::adapter::ListQuery,
        ) -> acp_adapter::acp::BoxFuture<
            'static,
            Result<acp_adapter::adapter::SessionPage, acp_adapter::acp::Error>,
        > {
            let sessions = if query
                .cwd
                .as_deref()
                .is_none_or(|cwd| cwd == std::path::Path::new("/work"))
            {
                vec![
                    acp_adapter::acp::v1::schema::SessionInfo::new("s1", "/work")
                        .title("Release prep".to_string())
                        .updated_at("2026-12-05T16:53:49Z".to_string()),
                ]
            } else {
                Vec::new()
            };
            Box::pin(async move {
                Ok(acp_adapter::adapter::SessionPage {
                    sessions,
                    next_cursor: None,
                })
            })
        }

        fn open(
            &self,
            _open: acp_adapter::adapter::Open,
        ) -> acp_adapter::acp::BoxFuture<
            'static,
            Result<acp_adapter::adapter::Opened, acp_adapter::acp::Error>,
        > {
            Box::pin(async { Err(acp_adapter::acp::Error::internal_error()) })
        }
    }

    fn past(infos: Vec<SessionInfo>) -> Vec<PastSession> {
        infos.into_iter().map(PastSession::from).collect()
    }

    fn release_prep() -> PastSession {
        PastSession {
            id: "s1".into(),
            title: Some("Release prep".into()),
            updated_at: Some("2026-12-05T16:53:49Z".into()),
        }
    }

    #[tokio::test]
    async fn an_agent_run_in_process_lists_its_sessions_in_the_folder() {
        let listing = Listing {
            lists: true,
            forks: false,
        };
        assert_eq!(
            past(
                listed_by(&listing, Some("/work".into()))
                    .await
                    .unwrap()
                    .sessions
            ),
            [release_prep()]
        );
        assert_eq!(
            past(
                listed_by(&listing, Some("/other".into()))
                    .await
                    .unwrap()
                    .sessions
            ),
            []
        );
    }

    #[tokio::test]
    async fn an_agent_run_in_process_asked_for_no_folder_lists_every_folder_its_sessions_ran_in() {
        let listing = Listing {
            lists: true,
            forks: false,
        };
        assert_eq!(
            folders_of(listed_by(&listing, None).await.unwrap().sessions),
            [SessionFolder {
                cwd: "/work".into(),
                updated_at: Some("2026-12-05T16:53:49Z".into()),
            }]
        );
    }

    #[test]
    fn each_folder_is_named_once_at_its_most_recent_session() {
        let info = |id: &str, cwd: &str, at: &str| {
            SessionInfo::new(id.to_string(), cwd).updated_at(at.to_string())
        };
        let folders = folders_of(vec![
            info("s3", "/b", "2026-12-06T00:00:00Z"),
            info("s2", "/a", "2026-12-05T00:00:00Z"),
            info("s1", "/b", "2026-12-04T00:00:00Z"),
        ]);
        assert_eq!(
            folders.iter().map(|f| f.cwd.clone()).collect::<Vec<_>>(),
            [PathBuf::from("/b"), PathBuf::from("/a")]
        );
        assert_eq!(
            folders[0].updated_at.as_deref(),
            Some("2026-12-06T00:00:00Z")
        );
    }

    #[tokio::test]
    async fn an_agent_run_in_process_that_keeps_no_sessions_lists_none() {
        let listing = Listing {
            lists: false,
            forks: false,
        };
        assert_eq!(
            past(
                listed_by(&listing, Some("/work".into()))
                    .await
                    .unwrap()
                    .sessions
            ),
            []
        );
    }

    #[tokio::test]
    async fn an_acp_agent_that_lists_its_sessions_is_asked_for_them() {
        let agent = acp_adapter::Adapter::new(Listing {
            lists: true,
            forks: false,
        });
        assert_eq!(
            past(
                listed_over_acp(agent, Some("/work".into()))
                    .await
                    .unwrap()
                    .sessions
            ),
            [release_prep()]
        );
    }

    #[tokio::test]
    async fn an_acp_agent_that_does_not_list_its_sessions_has_none() {
        let agent = acp_adapter::Adapter::new(Listing {
            lists: false,
            forks: false,
        });
        assert_eq!(
            past(
                listed_over_acp(agent, Some("/work".into()))
                    .await
                    .unwrap()
                    .sessions
            ),
            []
        );
    }

    #[tokio::test]
    async fn an_agent_run_in_process_says_whether_it_forks_the_sessions_it_lists() {
        for forks in [true, false] {
            let listing = Listing { lists: true, forks };
            let listed = listed_by(&listing, Some("/work".into())).await.unwrap();
            assert_eq!(listed.forks, forks);
        }
        // An agent that lists none may still fork a session named to it.
        let listing = Listing {
            lists: false,
            forks: true,
        };
        assert!(listed_by(&listing, None).await.unwrap().forks);
    }

    #[tokio::test]
    async fn an_acp_agent_says_whether_it_forks_as_it_is_asked_for_its_sessions() {
        for (lists, forks) in [(true, true), (true, false), (false, true)] {
            let agent = acp_adapter::Adapter::new(Listing { lists, forks });
            let listed = listed_over_acp(agent, Some("/work".into())).await.unwrap();
            assert_eq!(listed.forks, forks, "lists: {lists}");
        }
    }

    #[tokio::test]
    async fn claude_code_s_sessions_are_its_transcripts_in_the_folder() {
        let config = tempfile::tempdir().unwrap();
        let project = config.path().join("projects/-work");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(
            project.join("s1.jsonl"),
            "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"hi\"}}\n",
        )
        .unwrap();
        let mut claude = ClaudeConfig::new(Vec::new());
        claude.config_dir = Some(config.path().into());
        let backend = claude::ClaudeBackend::new(claude);
        let listed = past(
            listed_by(&backend, Some("/work".into()))
                .await
                .unwrap()
                .sessions,
        );
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "s1");
        assert_eq!(listed[0].title, None);
    }

    #[tokio::test]
    async fn an_agent_that_cannot_be_run_says_so_when_its_session_is_asked_for() {
        let dir = tempfile::tempdir().unwrap();
        let agent = AgentSpec::Acp {
            program: "/no/such/agent".into(),
            args: Vec::new(),
        };
        let chat = agent.start(dir.path().into()).unwrap();
        let waited = tokio::time::timeout(std::time::Duration::from_secs(10), chat.info()).await;
        assert!(
            waited
                .expect("the session says, one way or the other")
                .is_err()
        );
    }

    #[test]
    fn each_agent_run_through_acp_adapter_is_named_as_it_is_known() {
        let names = [
            AgentSpec::Gemini {
                model: None,
                resume: None,
            },
            AgentSpec::OpenCode { resume: None },
            AgentSpec::Goose { resume: None },
            AgentSpec::Qwen {
                model: None,
                resume: None,
            },
            AgentSpec::Pi {
                model: None,
                resume: None,
            },
        ]
        .map(|spec| spec.label());
        assert_eq!(
            names,
            ["Gemini CLI", "OpenCode", "Goose", "Qwen Code", "Pi"]
        );
    }

    #[test]
    fn an_agent_run_through_acp_adapter_signs_in_by_running_this_program_again() {
        let spec = AgentSpec::Qwen {
            model: None,
            resume: None,
        };
        assert_eq!(
            spec.terminal_invocation().unwrap(),
            Invocation {
                program: std::env::current_exe().unwrap(),
                args: vec![],
            }
        );
    }

    #[test]
    fn a_model_given_is_passed_on_as_the_agent_takes_it() {
        assert_eq!(
            gemini_config(Some("gemini-2.5-pro".into())).args,
            ["--model", "gemini-2.5-pro"]
        );
        assert_eq!(
            qwen_config(Some("qwen3-coder-plus".into())).args,
            ["--acp", "--model", "qwen3-coder-plus"]
        );
        assert_eq!(
            pi_config(Some("sonnet".into())).model.as_deref(),
            Some("sonnet")
        );
        assert!(gemini_config(None).args.is_empty());
    }

    #[test]
    fn goose_s_setup_starts_this_program_with_the_goose_login_marker() {
        let json = serde_json::to_value(&goose_config().login_methods).unwrap();
        assert_eq!(json[0]["args"][0], GOOSE_LOGIN);
        let args: Vec<OsString> = vec!["adroit-chat".into(), GOOSE_LOGIN.into(), "--login".into()];
        assert_eq!(
            goose_login(&args),
            Some(("goose".into(), vec!["configure".into()]))
        );
    }

    #[test]
    fn qwen_s_terminal_sign_ins_start_this_program_with_the_qwen_login_marker() {
        assert_eq!(
            qwen_config(None).login_prefix,
            Some(vec![QWEN_LOGIN.to_string()])
        );
        let args: Vec<OsString> = vec![
            "adroit-chat".into(),
            QWEN_LOGIN.into(),
            "--login=openai".into(),
        ];
        assert_eq!(qwen_login(&args).as_deref(), Some("openai"));
    }

    #[test]
    fn a_program_started_otherwise_runs_no_goose_or_qwen_login() {
        let args: Vec<OsString> =
            vec!["adroit-chat".into(), "qwen".into(), "--login=openai".into()];
        assert_eq!(run_goose_login(&args).unwrap(), None);
        assert_eq!(run_qwen_login(&args).unwrap(), None);
        let markers = [
            CLAUDE_LOGIN,
            CODEX_LOGIN,
            GOOSE_LOGIN,
            QWEN_LOGIN,
            PERMISSION_TOOL,
        ];
        let distinct: std::collections::BTreeSet<_> = markers.iter().collect();
        assert_eq!(distinct.len(), markers.len());
    }

    #[tokio::test]
    async fn gemini_cli_lists_no_sessions_and_is_not_started_to_say_so() {
        let spec = AgentSpec::Gemini {
            model: None,
            resume: None,
        };
        assert_eq!(spec.sessions("/work").await.unwrap(), []);
        assert_eq!(
            spec.session_list("/work").await.unwrap(),
            SessionList {
                sessions: Vec::new(),
                forks: false
            }
        );
    }

    #[tokio::test]
    async fn an_agent_acp_adapter_starts_first_lists_its_sessions_once_started() {
        let agent = Launching(async {
            Ok(acp_adapter::Adapter::new(Listing {
                lists: true,
                forks: false,
            }))
        });
        assert_eq!(
            past(
                listed_over_acp(agent, Some("/work".into()))
                    .await
                    .unwrap()
                    .sessions
            ),
            [release_prep()]
        );
    }

    #[tokio::test]
    async fn an_agent_acp_adapter_could_not_start_says_why_when_its_session_is_asked_for() {
        let chat = Chat::start_v2(
            || {
                Launching(async {
                    Err::<acp_adapter::Adapter<Listing>, _>(
                        acp_adapter::acp::Error::internal_error().data("no gemini on PATH"),
                    )
                })
            },
            std::env::temp_dir(),
        )
        .unwrap();
        let error = tokio::time::timeout(std::time::Duration::from_secs(10), chat.info())
            .await
            .expect("the session says, one way or the other")
            .unwrap_err();
        assert_eq!(error.code, -32603);
    }
}
