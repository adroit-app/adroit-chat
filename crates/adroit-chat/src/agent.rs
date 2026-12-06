//! Which agent the Chat talks to, and starting it.

use std::ffi::OsString;
use std::path::PathBuf;

use std::time::Duration;

use acp_adapter::Backend;
use acp_adapter::acp::schema::ProtocolVersion;
use acp_adapter::acp::v1::schema::{InitializeRequest, ListSessionsRequest, SessionInfo};
use acp_adapter::acp::{Client, ConnectTo};
use acp_adapter::adapter::ListQuery;
use acp_adapter::claude::{self, ClaudeConfig};
use acp_adapter::codex::{self, CodexConfig};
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

/// The first page of the sessions `backend` lists in `cwd`; none when it
/// keeps none.
async fn listed_by(
    backend: &impl Backend,
    cwd: PathBuf,
) -> Result<Vec<PastSession>, acp_adapter::acp::Error> {
    if !backend.info().list_sessions {
        return Ok(Vec::new());
    }
    let query = ListQuery {
        cwd: Some(cwd),
        cursor: None,
    };
    let page = backend.list_sessions(query).await?;
    Ok(page.sessions.into_iter().map(PastSession::from).collect())
}

/// The first page of the sessions `agent` lists in `cwd` over ACP; none
/// when it does not advertise `session/list`.
async fn listed_over_acp(
    agent: impl ConnectTo<Client> + 'static,
    cwd: PathBuf,
) -> Result<Vec<PastSession>, acp_adapter::acp::Error> {
    let listing = Client.v1().connect_with(agent, async move |cx| {
        let init = cx
            .send_request(InitializeRequest::new(ProtocolVersion::V1))
            .block_task()
            .await?;
        if init.agent_capabilities.session_capabilities.list.is_none() {
            return Ok(Vec::new());
        }
        let listed = cx
            .send_request(ListSessionsRequest::new().cwd(cwd))
            .block_task()
            .await?;
        Ok(listed.sessions.into_iter().map(PastSession::from).collect())
    });
    tokio::time::timeout(LISTING, listing).await.map_err(|_| {
        acp_adapter::acp::Error::internal_error().data("the agent did not list its sessions")
    })?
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
    /// A program that speaks ACP itself, passed through acp-adapter.
    Acp { program: String, args: Vec<String> },
}

impl AgentSpec {
    /// How the window names the agent.
    pub fn label(&self) -> String {
        match self {
            Self::Claude { .. } => "Claude Code".into(),
            Self::Codex { .. } => "Codex".into(),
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
            Self::Claude { .. } | Self::Codex { .. } => Invocation {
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
        let cwd = cwd.into();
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
            Self::Acp { program, args } => {
                listed_over_acp(acp_adapter::wrap::wrap(program, args.clone()), cwd).await
            }
        }
    }

    /// Starts the agent with a session in `cwd`.
    pub fn start(self, cwd: PathBuf) -> std::io::Result<Chat> {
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
                let make = move || claude::adapter(config.clone());
                // A session continued is resumed, so its history is in the transcript.
                match resume {
                    Some(id) => Chat::resume_v2(make, cwd, id)?,
                    None => Chat::start_v2(make, cwd)?,
                }
            }
            Self::Codex { model, resume } => {
                let mut config = CodexConfig::new();
                config.model = model;
                config.login_methods = codex::auth::login_methods(&[CODEX_LOGIN.into()]);
                let make = move || codex::adapter(config.clone());
                // A thread continued is resumed, so its history is in the transcript.
                match resume {
                    Some(id) => Chat::resume_v2(make, cwd, id)?,
                    None => Chat::start_v2(make, cwd)?,
                }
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
    /// `lists` says it can.
    struct Listing {
        lists: bool,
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
            }
        }

        fn list_sessions(
            &self,
            query: acp_adapter::adapter::ListQuery,
        ) -> acp_adapter::acp::BoxFuture<
            'static,
            Result<acp_adapter::adapter::SessionPage, acp_adapter::acp::Error>,
        > {
            let sessions = if query.cwd.as_deref() == Some(std::path::Path::new("/work")) {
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

    fn release_prep() -> PastSession {
        PastSession {
            id: "s1".into(),
            title: Some("Release prep".into()),
            updated_at: Some("2026-12-05T16:53:49Z".into()),
        }
    }

    #[tokio::test]
    async fn an_agent_run_in_process_lists_its_sessions_in_the_folder() {
        let listing = Listing { lists: true };
        assert_eq!(
            listed_by(&listing, "/work".into()).await.unwrap(),
            [release_prep()]
        );
        assert_eq!(listed_by(&listing, "/other".into()).await.unwrap(), []);
    }

    #[tokio::test]
    async fn an_agent_run_in_process_that_keeps_no_sessions_lists_none() {
        let listing = Listing { lists: false };
        assert_eq!(listed_by(&listing, "/work".into()).await.unwrap(), []);
    }

    #[tokio::test]
    async fn an_acp_agent_that_lists_its_sessions_is_asked_for_them() {
        let agent = acp_adapter::Adapter::new(Listing { lists: true });
        assert_eq!(
            listed_over_acp(agent, "/work".into()).await.unwrap(),
            [release_prep()]
        );
    }

    #[tokio::test]
    async fn an_acp_agent_that_does_not_list_its_sessions_has_none() {
        let agent = acp_adapter::Adapter::new(Listing { lists: false });
        assert_eq!(listed_over_acp(agent, "/work".into()).await.unwrap(), []);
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
        let listed = listed_by(&backend, "/work".into()).await.unwrap();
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
}
