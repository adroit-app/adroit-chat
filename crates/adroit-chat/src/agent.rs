//! Which agent the Chat talks to, and starting it.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::time::Duration;

use acp_adapter::Backend;
use acp_adapter::acp::schema::ProtocolVersion;
use acp_adapter::acp::v1::schema::{
    AuthMethodTerminal, InitializeRequest, ListSessionsRequest, SessionInfo,
};
use acp_adapter::acp::{Client, ConnectTo};
use acp_adapter::adapter::ListQuery;
use acp_adapter::antigravity;
use acp_adapter::claude::{self, ClaudeConfig};
use acp_adapter::codex::{self, CodexConfig};
use acp_adapter::command::{Env, LoginCommand};
use acp_adapter::gemini::{self, GeminiConfig};
use acp_adapter::goose::{self, GooseConfig};
use acp_adapter::opencode::{self, OpenCodeConfig};
use acp_adapter::pi::{self, PiConfig};
use acp_adapter::qwen;
use acp_adapter::wrap::{self, WrapConfig};
use agent_client_protocol::UntypedMessage;
use agent_client_protocol::v2::InitializeOutcome;
use serde::Serialize;
use serde_json::{Value, json};

use crate::bridge::{self, ToUi};
use crate::chat::Chat;
use crate::chat_v2;
use crate::terminal::Invocation;
use program::Program;

mod kind;
mod program;

pub use kind::*;

/// How long an ACP agent is given to start and list its sessions.
const LISTING: Duration = Duration::from_secs(20);

/// The variable that lets Claude Code offer its Artifact tools when it is
/// not run in a terminal.
const CLAUDE_ARTIFACT: &str = "CLAUDE_CODE_ARTIFACT";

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

/// The config options a session `agent` opens in `cwd`, or `resume`
/// continued there, would start with, without opening one
/// (`session/options`); none when the agent does not tell them.
async fn options_over_acp(
    agent: impl ConnectTo<Client> + 'static,
    cwd: PathBuf,
    resume: Option<String>,
) -> Result<Option<Value>, acp_adapter::acp::Error> {
    let reading = Client.v2().connect_with(agent, async move |cx| {
        let InitializeOutcome::Initialized(init) = cx
            .send_initialize(chat_v2::initialize())
            .block_task()
            .await?
        else {
            return Ok(None);
        };
        if ToUi::json(&init.capabilities)["session"]["options"].is_null() {
            return Ok(None);
        }
        let mut params = json!({ "cwd": cwd });
        if let Some(resume) = resume {
            params["sessionId"] = json!(resume);
        }
        let read = UntypedMessage::new("session/options", params)?;
        let mut told = cx.send_request(read).block_task().await?;
        Ok(Some(told["configOptions"].take()))
    });
    tokio::time::timeout(LISTING, reading).await.map_err(|_| {
        acp_adapter::acp::Error::internal_error().data("the agent did not tell its options in time")
    })?
}

/// The id acp-adapter gives the config option that picks the model.
const MODEL: &str = "model";

/// The model Claude Code lists for its own choice, which its command line
/// takes no name for.
const NO_MODEL: &str = "default";

/// The model a session set to `starting` moves to from the one `options` are
/// for, when the agent lists it.
fn other_model(options: &Value, starting: &BTreeMap<String, String>) -> Option<String> {
    bridge::default_changes(options, starting)
        .into_iter()
        .find(|(id, _)| id == MODEL)
        .and_then(|(_, model)| Some(model.as_str()?.to_string()))
        .filter(|model| model != NO_MODEL)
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
/// `fork`; whichever it opens, with `defaults` (see [`Chat::start_v2_with`]).
fn open<A, F>(
    make: F,
    cwd: PathBuf,
    resume: Option<String>,
    fork: bool,
    defaults: BTreeMap<String, String>,
) -> std::io::Result<Chat>
where
    A: ConnectTo<Client> + Send + 'static,
    F: Fn() -> A + Send + 'static,
{
    match resume {
        Some(id) if fork => Chat::fork_v2_with(make, cwd, id, defaults),
        Some(id) => Chat::resume_v2_with(make, cwd, id, defaults),
        None => Chat::start_v2_with(make, cwd, defaults),
    }
}

/// The arguments that give an agent that takes `--model` its model.
fn model_args(model: Option<String>) -> Vec<OsString> {
    model
        .into_iter()
        .flat_map(|model| ["--model".into(), model.into()])
        .collect()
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

/// The argument that starts this program as Antigravity's terminal login.
pub const ANTIGRAVITY_LOGIN: &str = "--acp-antigravity-login";

/// The argument after which this program runs one of Qwen Code's terminal
/// sign-ins, named by the `--login=<id>` after it; see [`run_qwen_login`].
pub const QWEN_LOGIN: &str = "--acp-qwen-login";

/// Whether an agent is signed in, as its own program says.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SignIn {
    SignedIn,
    SignedOut,
    /// Its program could not be run, or did not say.
    Unknown,
}

/// What reading Codex's account told of its sign-in. acp-adapter reads the
/// account only on the way to its usage, and says it has none in words.
fn codex_sign_in(
    read: Result<acp_adapter::usage::AccountUsage, acp_adapter::usage::UsageError>,
) -> SignIn {
    match read {
        Ok(_) => SignIn::SignedIn,
        Err(acp_adapter::usage::UsageError::Failed(why)) if why == "Codex is not signed in" => {
            SignIn::SignedOut
        }
        Err(_) => SignIn::Unknown,
    }
}

/// An agent the Chat can run: one a host describes, or a kind as it runs by
/// itself, with what the command line adds.
#[derive(Clone, Debug, PartialEq)]
pub struct AgentSpec {
    pub agent: Agent,
    /// The model the command line names, over the one the agent is set up
    /// with.
    pub model: Option<String>,
    /// Claude Code's `--permission-mode`, as the command line names it; its
    /// own settings decide without one.
    pub permission_mode: Option<String>,
    /// A session or thread to continue.
    pub resume: Option<String>,
    /// The config options picked for this session, by option id, over the
    /// defaults the agent is set up with.
    pub options: BTreeMap<String, String>,
    /// The program and arguments Claude Code starts as its permission
    /// prompt tool; [`permission_helper`] for this program.
    pub permission_helper: Vec<OsString>,
}

impl AgentSpec {
    /// `agent`, starting a new session, with nothing the command line adds.
    pub fn new(agent: Agent) -> Self {
        Self {
            agent,
            model: None,
            permission_mode: None,
            resume: None,
            options: BTreeMap::new(),
            permission_helper: Vec::new(),
        }
    }

    /// The config options the session is set to once it opens: those picked
    /// for it, over the agent's defaults.
    pub fn starting_options(&self) -> BTreeMap<String, String> {
        let mut options = self.agent.defaults.clone();
        options.extend(self.options.clone());
        options
    }

    /// How the window names the agent: its name, or its kind's.
    pub fn label(&self) -> String {
        self.agent.label()
    }

    /// The model the agent starts with: the command line's, else the one it
    /// is set up with.
    pub fn model(&self) -> Option<String> {
        let set_up = match &self.agent.kind {
            Kind::Gemini { model } | Kind::Qwen { model } => model.clone(),
            // Pi run by itself from the command line has no model of the
            // user's: Pi's settings decide.
            Kind::Pi { model } => Some(model.clone()).filter(|model| !model.is_empty()),
            _ => None,
        };
        self.model.clone().or(set_up)
    }

    /// A path the agent is described with, its leading `~` read as the home
    /// folder.
    fn path(path: &Path) -> PathBuf {
        expanded(path.to_string_lossy(), dirs::home_dir().as_deref())
    }

    /// The program the agent runs ([`Agent::program`]).
    fn program(&self) -> PathBuf {
        self.agent.program().unwrap_or_default()
    }

    fn args(&self) -> Vec<OsString> {
        self.agent.args.iter().map(OsString::from).collect()
    }

    /// The environment every process of the agent runs with, over the app's.
    fn env(&self) -> Env {
        acp_adapter::command::env(&self.agent.env)
    }

    pub(crate) fn claude_config(&self) -> ClaudeConfig {
        let mut config = ClaudeConfig::new(self.permission_helper.clone());
        config.program = self.program();
        config.model = self.model.clone();
        config.permission_mode = self.permission_mode.clone();
        config.args = self.args();
        config.env = self.env();
        // Claude Code withholds its Artifact tools in print mode, which
        // acp-adapter drives it through, unless this is set; the terminal
        // offers them without it.
        if !self.agent.env.contains_key(CLAUDE_ARTIFACT) {
            config
                .env
                .insert(0, (CLAUDE_ARTIFACT.into(), OsString::from("1")));
        }
        if let Kind::Claude {
            config_dir: Some(dir),
        } = &self.agent.kind
        {
            config.config_dir = Some(Self::path(dir));
        }
        config.login_methods = claude::auth::login_methods(&self.login_prefix(CLAUDE_LOGIN));
        config
    }

    pub(crate) fn codex_config(&self) -> CodexConfig {
        let mut config = CodexConfig::new();
        config.program = self.program();
        config.model = self.model.clone();
        config.args = self.args();
        config.env = self.env();
        if let Kind::Codex { home: Some(home) } = &self.agent.kind {
            config.home = Some(Self::path(home));
        }
        config.login_methods = codex::auth::login_methods(&self.login_prefix(CODEX_LOGIN));
        config
    }

    pub(crate) fn gemini_config(&self) -> GeminiConfig {
        let mut config = GeminiConfig::new();
        config.program = self.program();
        config.args = model_args(self.model())
            .into_iter()
            .chain(self.args())
            .collect();
        config.env = self.env();
        config
    }

    pub(crate) fn opencode_config(&self) -> OpenCodeConfig {
        OpenCodeConfig {
            program: self.program(),
            args: self.args(),
            env: self.env(),
        }
    }

    pub(crate) fn goose_config(&self) -> GooseConfig {
        let mut config = GooseConfig::new();
        config.program = self.program();
        config.args = self.args();
        config.env = self.env();
        config.login_methods = goose::auth::login_methods(&self.login_prefix(GOOSE_LOGIN));
        config
    }

    pub(crate) fn qwen_config(&self) -> WrapConfig {
        let mut config = qwen::config(model_args(self.model()).into_iter().chain(self.args()));
        config.program = self.program();
        config.env = self.env();
        config.login_prefix = Some(self.login_prefix(QWEN_LOGIN));
        config
    }

    pub(crate) fn antigravity_config(&self) -> WrapConfig {
        let mut config = antigravity::config(self.args());
        config.program = self.program();
        config.env = self.env();
        config.login_methods = antigravity_login_methods(&self.login_prefix(ANTIGRAVITY_LOGIN));
        config
    }

    pub(crate) fn pi_config(&self) -> PiConfig {
        let mut config = PiConfig::new();
        config.program = self.program();
        config.model = self.model();
        config.args = self.args();
        config.env = self.env();
        config
    }

    /// The program an agent that speaks ACP runs as, with its arguments:
    /// its command, its program set up over the command's first word.
    fn acp_command(&self) -> (PathBuf, Vec<String>) {
        let command = match &self.agent.kind {
            Kind::Acp { command } => command.as_slice(),
            _ => &[],
        };
        let rest = command.split_first().map_or(&[][..], |(_, rest)| rest);
        let args = rest.iter().chain(&self.agent.args).cloned().collect();
        (self.program(), args)
    }

    /// The program an agent that speaks ACP runs as, started in `cwd` when
    /// given.
    fn acp_program(&self, cwd: Option<PathBuf>) -> Program {
        let (program, args) = self.acp_command();
        Program {
            program,
            args,
            env: self.agent.env.clone(),
            cwd,
        }
    }

    /// The arguments a terminal sign-in method starts this program with
    /// before its own: `marker`, then the agent, so the sign-in runs the
    /// agent as it is set up.
    fn login_prefix(&self, marker: &str) -> Vec<String> {
        vec![marker.to_string(), format!("{AGENT_ARG}{}", self.agent.id)]
    }

    /// The command the agent's terminal sign-in methods run again: a program
    /// with the arguments it was started with, or this program for an agent
    /// run in-process, whose methods' arguments say what to run.
    pub fn terminal_invocation(&self) -> std::io::Result<Invocation> {
        Ok(match &self.agent.kind {
            Kind::Acp { .. } => {
                let (program, args) = self.acp_command();
                Invocation { program, args }
            }
            _ => Invocation {
                program: std::env::current_exe()?,
                args: Vec::new(),
            },
        })
    }

    /// The command line that signs the agent in from a terminal, in the
    /// account its sessions run in, as its first terminal sign-in method
    /// does: Claude Code's subscription login, Codex's in the browser,
    /// Goose's `goose configure`, Antigravity CLI's `agy acp --login`, or the
    /// first terminal sign-in Qwen Code advertises, read from Qwen Code when
    /// the sign-in runs. It starts this program again naming the agent by its
    /// id alone; that process reads how the agent is set up, so nothing the
    /// agent is set up with, its environment least of all, is on the line.
    /// None for a kind that signs in another way: Gemini CLI, OpenCode, Pi
    /// and an agent that speaks ACP itself.
    pub fn terminal_sign_in(&self) -> std::io::Result<Option<String>> {
        let first = |methods: Vec<AuthMethodTerminal>| methods.into_iter().next().map(|m| m.args);
        let args = match &self.agent.kind {
            Kind::Claude { .. } => first(claude::auth::login_methods(
                &self.login_prefix(CLAUDE_LOGIN),
            )),
            Kind::Codex { .. } => {
                first(codex::auth::login_methods(&self.login_prefix(CODEX_LOGIN)))
            }
            Kind::Goose => first(goose::auth::login_methods(&self.login_prefix(GOOSE_LOGIN))),
            Kind::Antigravity => first(antigravity_login_methods(
                &self.login_prefix(ANTIGRAVITY_LOGIN),
            )),
            // Qwen Code's methods are known only by starting it, which a
            // command line is not held up for: the sign-in reads them.
            Kind::Qwen { .. } => Some(self.login_prefix(QWEN_LOGIN)),
            _ => None,
        };
        let Some(args) = args else {
            return Ok(None);
        };
        let method = crate::bridge::TerminalMethod {
            args,
            env: BTreeMap::new(),
        };
        Ok(Some(self.terminal_invocation()?.line(&method)))
    }

    /// Whether the agent is signed in, in the account its sessions run in,
    /// as its program says. Only Claude Code and Codex answer, the kinds
    /// acp-adapter reads a sign-in for; Gemini CLI, Qwen Code, Goose,
    /// OpenCode, Antigravity CLI, Pi and an agent that speaks ACP itself
    /// give none, and say they need a sign-in only when a session is opened.
    pub async fn sign_in(&self) -> Option<SignIn> {
        match &self.agent.kind {
            Kind::Claude { .. } => {
                let config = self.claude_config();
                // The login runs with the environment the sessions do, its
                // configuration folder among it.
                let env = config.login_command(false).env;
                Some(
                    match claude::process::sign_in(&config.program, &env).await {
                        claude::auth::SignIn::SignedIn => SignIn::SignedIn,
                        claude::auth::SignIn::SignedOut => SignIn::SignedOut,
                        claude::auth::SignIn::Unknown => SignIn::Unknown,
                    },
                )
            }
            Kind::Codex { .. } => {
                let account = self.codex_config().account();
                Some(codex_sign_in(acp_adapter::usage::read(&account).await))
            }
            _ => None,
        }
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

    /// The config options (ACP's `configOptions`) a session started in `cwd`
    /// would open with, or the one [`AgentSpec::resume`] names continued
    /// there, the agent's defaults applied, without opening one; none for an
    /// agent that does not tell them before a session.
    pub async fn session_options(
        &self,
        cwd: impl Into<PathBuf>,
    ) -> Result<Option<Value>, acp_adapter::acp::Error> {
        // acp-adapter tells them for these alone: starting another kind only
        // to hear that it does not would cost its start for nothing.
        if !matches!(
            self.agent.kind,
            Kind::Claude { .. } | Kind::Codex { .. } | Kind::Acp { .. }
        ) {
            return Ok(None);
        }
        let cwd = cwd.into();
        let starting = self.starting_options();
        let mut spec = self.clone();
        if let Some(picked) = self.options.get(MODEL).filter(|model| *model != NO_MODEL) {
            spec.model = Some(picked.clone());
        }
        let mut options = spec.options_in(&cwd).await?;
        // The agent starts with its own model and is then set to the one
        // chosen, whose other options, such as its efforts, may differ.
        if !matches!(self.agent.kind, Kind::Acp { .. })
            && let Some(model) = options
                .as_ref()
                .and_then(|options| other_model(options, &starting))
        {
            spec.model = Some(model);
            options = spec.options_in(&cwd).await?;
        }
        Ok(options.map(|options| bridge::with_defaults(options, &starting)))
    }

    async fn options_in(&self, cwd: &Path) -> Result<Option<Value>, acp_adapter::acp::Error> {
        let connection = self.connection_in(cwd);
        options_over_acp(connection, cwd.to_path_buf(), self.resume.clone()).await
    }

    /// The folders the agent has sessions in, most recently used first;
    /// none for an agent that does not list its sessions without a folder.
    pub async fn session_folders(&self) -> Result<Vec<SessionFolder>, acp_adapter::acp::Error> {
        Ok(folders_of(self.listed(None).await?.sessions))
    }

    async fn listed(&self, cwd: Option<PathBuf>) -> Result<Listed, acp_adapter::acp::Error> {
        match &self.agent.kind {
            Kind::Claude { .. } => {
                // The permission tool serves sessions; a listing starts none.
                let mut config = self.claude_config();
                config.permission_helper = Vec::new();
                listed_by(&claude::ClaudeBackend::new(config), cwd).await
            }
            Kind::Codex { .. } => {
                listed_by(&codex::CodexBackend::new(self.codex_config()), cwd).await
            }
            // Gemini CLI keeps no list of its sessions, so it is not started to say so.
            Kind::Gemini { .. } => Ok(Listed {
                sessions: Vec::new(),
                forks: false,
            }),
            Kind::OpenCode => {
                listed_over_acp(Launching(opencode::adapter(self.opencode_config())), cwd).await
            }
            Kind::Goose => {
                listed_over_acp(Launching(goose::adapter(self.goose_config())), cwd).await
            }
            Kind::Qwen { .. } => {
                listed_over_acp(Launching(qwen::adapter(self.qwen_config())), cwd).await
            }
            Kind::Antigravity => {
                listed_over_acp(
                    Launching(antigravity::adapter(self.antigravity_config())),
                    cwd,
                )
                .await
            }
            Kind::Pi { .. } => listed_by(&pi::PiBackend::new(self.pi_config()), cwd).await,
            Kind::Acp { .. } => listed_over_acp(self.acp_program(cwd.clone()), cwd).await,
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

    /// The agent, for an ACP client to connect to: started as it is set up
    /// each time a client connects, and ended with the connection. The
    /// client speaks ACP v2, or v1 to an agent that speaks only v1.
    pub fn connection(&self) -> AgentConnection {
        AgentConnection {
            spec: self.clone(),
            cwd: None,
        }
    }

    /// As [`AgentSpec::connection`], with an agent that runs as its own
    /// program (`acp`) started in `cwd` rather than where this process
    /// runs. Every other kind starts its program for each session, in the
    /// folder the session opens in, whichever connection it is.
    pub fn connection_in(&self, cwd: impl Into<PathBuf>) -> AgentConnection {
        AgentConnection {
            spec: self.clone(),
            cwd: Some(cwd.into()),
        }
    }

    fn launch(self, cwd: PathBuf, fork: bool) -> std::io::Result<Chat> {
        let invocation = self.terminal_invocation()?;
        let defaults = self.starting_options();
        let connection = self.connection_in(&cwd);
        let make = move || connection.clone();
        let chat = match self.agent.kind {
            // A wrapped agent is passed through as it is: v2 when it speaks it,
            // otherwise v1 without acp-adapter's queue.
            Kind::Acp { .. } => Chat::start_v2_with(make, cwd, defaults)?,
            _ => open(make, cwd, self.resume, fork, defaults)?,
        };
        Ok(chat.with_terminal_invocation(invocation))
    }
}

/// An agent as a host sets it up, for an ACP client to connect to; see
/// [`AgentSpec::connection`] and [`AgentSpec::connection_in`].
#[derive(Clone, Debug)]
pub struct AgentConnection {
    spec: AgentSpec,
    /// The folder an `acp` agent's program starts in.
    cwd: Option<PathBuf>,
}

impl ConnectTo<Client> for AgentConnection {
    async fn connect_to(
        self,
        client: impl ConnectTo<acp_adapter::acp::Agent>,
    ) -> Result<(), acp_adapter::acp::Error> {
        let Self { spec, cwd } = self;
        match &spec.agent.kind {
            Kind::Claude { .. } => {
                claude::adapter(spec.claude_config())
                    .connect_to(client)
                    .await
            }
            Kind::Codex { .. } => codex::adapter(spec.codex_config()).connect_to(client).await,
            Kind::Gemini { .. } => {
                Launching(gemini::adapter(spec.gemini_config()))
                    .connect_to(client)
                    .await
            }
            Kind::OpenCode => {
                Launching(opencode::adapter(spec.opencode_config()))
                    .connect_to(client)
                    .await
            }
            Kind::Goose => {
                Launching(goose::adapter(spec.goose_config()))
                    .connect_to(client)
                    .await
            }
            Kind::Qwen { .. } => {
                Launching(qwen::adapter(spec.qwen_config()))
                    .connect_to(client)
                    .await
            }
            Kind::Antigravity => {
                Launching(antigravity::adapter(spec.antigravity_config()))
                    .connect_to(client)
                    .await
            }
            Kind::Pi { .. } => pi::adapter(spec.pi_config()).connect_to(client).await,
            Kind::Acp { .. } => spec.acp_program(cwd).connect_to(client).await,
        }
    }
}

/// The argument, after a sign-in marker, that names the agent the sign-in
/// is for by its id: `--agent=<id>`.
pub const AGENT_ARG: &str = "--agent=";

/// The agent a terminal sign-in started with `args` after `marker` is for:
/// the one `set_up` gives for the id [`AGENT_ARG`] names, when it is of
/// `kind`, or else `kind` as it runs by itself. None when `args` are not
/// that sign-in's.
fn login_agent(
    args: &[OsString],
    marker: &str,
    kind: &str,
    set_up: impl Fn(&str) -> Option<Agent>,
) -> Option<AgentSpec> {
    if args.get(1).and_then(|a| a.to_str()) != Some(marker) {
        return None;
    }
    let id = args[2..]
        .iter()
        .find_map(|a| a.to_str()?.strip_prefix(AGENT_ARG));
    let agent = id
        .and_then(set_up)
        .filter(|agent| agent.kind.name() == kind)
        .or_else(|| Agent::by_itself(kind))?;
    Some(AgentSpec::new(agent))
}

/// Runs `login` in this terminal and returns its exit code.
fn run_login(login: LoginCommand) -> std::io::Result<Option<i32>> {
    let status = login.command().status()?;
    Ok(Some(status.code().unwrap_or(1)))
}

/// The login [`run_claude_login`] runs for `args`, for the agent `set_up`
/// gives; none when they are not a Claude Code sign-in method's.
fn claude_login(args: &[OsString], set_up: impl Fn(&str) -> Option<Agent>) -> Option<LoginCommand> {
    let agent = login_agent(args, CLAUDE_LOGIN, "claude", set_up)?;
    let console = args.iter().any(|a| a == "--console");
    Some(agent.claude_config().login_command(console))
}

/// When `args` (the program's own, its name first) start it as a terminal
/// sign-in method for Claude Code, runs `claude auth login` in this
/// terminal, for the agent as it is set up, and returns its exit code.
/// `set_up` gives the agent the host has set up under an id, which the
/// sign-in names; it is asked only when `args` are a sign-in's. A program
/// embedding the Chat calls this first thing in `main`, beside
/// [`serve_permission_tool`].
pub fn run_claude_login(
    args: &[OsString],
    set_up: impl Fn(&str) -> Option<Agent>,
) -> std::io::Result<Option<i32>> {
    match claude_login(args, set_up) {
        Some(login) => run_login(login),
        None => Ok(None),
    }
}

/// The login [`run_codex_login`] runs for `args`, for the agent `set_up`
/// gives; none when they are not a Codex sign-in method's.
fn codex_login(args: &[OsString], set_up: impl Fn(&str) -> Option<Agent>) -> Option<LoginCommand> {
    let agent = login_agent(args, CODEX_LOGIN, "codex", set_up)?;
    let device = args.iter().any(|a| a == "--device-auth");
    Some(agent.codex_config().login_command(device))
}

/// When `args` (the program's own, its name first) start it as a terminal
/// sign-in method for Codex, runs `codex login` in this terminal, for the
/// agent `set_up` gives as [`run_claude_login`] does, and returns its exit
/// code. A program embedding the Chat calls this first thing in `main`,
/// beside [`run_claude_login`].
pub fn run_codex_login(
    args: &[OsString],
    set_up: impl Fn(&str) -> Option<Agent>,
) -> std::io::Result<Option<i32>> {
    match codex_login(args, set_up) {
        Some(login) => run_login(login),
        None => Ok(None),
    }
}

/// The setup [`run_goose_login`] runs for `args`, for the agent `set_up`
/// gives; none when they are not Goose's sign-in method's.
fn goose_login(args: &[OsString], set_up: impl Fn(&str) -> Option<Agent>) -> Option<LoginCommand> {
    let agent = login_agent(args, GOOSE_LOGIN, "goose", set_up)?;
    Some(agent.goose_config().login_command())
}

/// When `args` (the program's own, its name first) start it as Goose's
/// terminal sign-in method, runs `goose configure` in this terminal, for
/// the agent `set_up` gives as [`run_claude_login`] does, and returns its
/// exit code. A program embedding the Chat calls this first thing in
/// `main`, beside [`run_claude_login`].
pub fn run_goose_login(
    args: &[OsString],
    set_up: impl Fn(&str) -> Option<Agent>,
) -> std::io::Result<Option<i32>> {
    match goose_login(args, set_up) {
        Some(login) => run_login(login),
        None => Ok(None),
    }
}

/// Antigravity CLI's terminal sign-in method, for a client to run with its
/// `args` appended to this program: `prefix`, then the flag `agy acp` takes.
fn antigravity_login_methods(prefix: &[String]) -> Vec<AuthMethodTerminal> {
    let args = prefix
        .iter()
        .cloned()
        .chain(["--login".to_string()])
        .collect::<Vec<_>>();
    vec![AuthMethodTerminal::new("terminal-login", "Log in from the terminal").args(args)]
}

fn antigravity_login(
    args: &[OsString],
    set_up: impl Fn(&str) -> Option<Agent>,
) -> Option<std::process::Command> {
    let agent = login_agent(args, ANTIGRAVITY_LOGIN, "antigravity", set_up)?;
    let config = agent.antigravity_config();
    let mut command = std::process::Command::new(config.program);
    command.args(config.args).arg("--login").envs(config.env);
    Some(command)
}

/// Runs Antigravity's terminal sign-in for the configured agent named in
/// `args`, as [`run_claude_login`] does. Hosts call this before opening any
/// window, so `agy acp --login` inherits the terminal.
pub fn run_antigravity_login(
    args: &[OsString],
    set_up: impl Fn(&str) -> Option<Agent>,
) -> std::io::Result<Option<i32>> {
    match antigravity_login(args, set_up) {
        Some(mut command) => command
            .status()
            .map(|status| Some(status.code().unwrap_or(1))),
        None => Ok(None),
    }
}

/// When `args` (the program's own, its name first) start it as one of Qwen
/// Code's terminal sign-in methods, runs that sign-in, as Qwen Code
/// describes it, in this terminal, for the agent `set_up` gives as
/// [`run_claude_login`] does, and returns its exit code. Started with no
/// method named, as [`AgentSpec::terminal_sign_in`] starts it, it runs the
/// first terminal sign-in Qwen Code advertises. A program embedding the
/// Chat calls this first thing in `main`, beside [`run_claude_login`].
pub fn run_qwen_login(
    args: &[OsString],
    set_up: impl Fn(&str) -> Option<Agent>,
) -> std::io::Result<Option<i32>> {
    let Some(method) = qwen_login(args) else {
        return Ok(None);
    };
    let Some(agent) = login_agent(args, QWEN_LOGIN, "qwen", set_up) else {
        return Ok(None);
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let login = runtime
        .block_on(qwen_login_command(&agent.qwen_config(), method.as_deref()))
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    run_login(login)
}

/// Whether `args` start this program as a Qwen Code sign-in, with the id of
/// the method they name, if any; none when they are not a Qwen Code
/// sign-in's.
fn qwen_login(args: &[OsString]) -> Option<Option<String>> {
    if args.get(1).and_then(|a| a.to_str()) != Some(QWEN_LOGIN) {
        return None;
    }
    Some(
        args[2..]
            .iter()
            .find_map(|a| a.to_str()?.strip_prefix("--login="))
            .map(str::to_string),
    )
}

/// The command of the Qwen Code terminal sign-in `method`, or of the first
/// one Qwen Code advertises when none is named. Qwen Code is started to
/// read its methods.
async fn qwen_login_command(
    config: &WrapConfig,
    method: Option<&str>,
) -> Result<LoginCommand, acp_adapter::acp::Error> {
    let method = match method {
        Some(method) => method.to_string(),
        None => {
            let described = wrap::process::call(
                &config.command(),
                &std::env::temp_dir(),
                None,
                serde_json::Value::Null,
            )
            .await?;
            let first = wrap::translate::terminal_logins(&described)
                .into_iter()
                .next();
            first
                .ok_or_else(|| {
                    acp_adapter::acp::Error::invalid_params()
                        .data("Qwen Code offers no sign-in that runs in a terminal")
                })?
                .id
                .0
                .to_string()
        }
    };
    // acp-adapter takes a method by its id and reads the methods again for
    // it, so Qwen Code is started a second time when none was named.
    wrap::login_command(config, &method).await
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
    use pretty_assertions::assert_eq;

    /// A shell script at `path` that runs `body`, ready to run.
    #[cfg(unix)]
    fn script(path: &std::path::Path, body: &str) {
        use std::io::Write;
        // Written by a child, not with `std::fs::write`: a test running
        // beside this one may fork while this process holds the file open
        // for writing, and running it then fails with "Text file busy".
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", "cat > \"$1\" && chmod 755 \"$1\"", "sh"])
            .arg(path)
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        write!(stdin, "#!/bin/sh\n{body}\n").unwrap();
        drop(stdin);
        assert!(child.wait().unwrap().success());
    }

    /// The agent a host sets up as `agent`.
    fn set_up(agent: serde_json::Value) -> AgentSpec {
        AgentSpec::new(serde_json::from_value(agent).unwrap())
    }

    fn by_itself(kind: &str) -> AgentSpec {
        AgentSpec::new(Agent::by_itself(kind).unwrap())
    }

    /// The agents a host has set up as `agents`, looked up by id.
    fn set_up_as(agents: serde_json::Value) -> impl Fn(&str) -> Option<Agent> {
        let agents: Vec<Agent> = serde_json::from_value(agents).unwrap();
        move |id| agents.iter().find(|agent| agent.id == id).cloned()
    }

    fn args(args: &[&str]) -> Vec<OsString> {
        args.iter().map(OsString::from).collect()
    }

    fn env(pairs: &[(&str, &str)]) -> Env {
        acp_adapter::command::env(pairs.iter().copied())
    }

    #[test]
    fn an_agent_signs_in_from_a_terminal_by_this_program_naming_it_by_its_id() {
        let exe = std::env::current_exe().unwrap();
        let claude = set_up(json!({
            "id": "work", "kind": "claude", "configDir": "/c", "program": "/opt/claude",
        }));
        assert_eq!(
            claude.terminal_sign_in().unwrap().unwrap(),
            format!("{} --acp-claude-login --agent=work --login", exe.display())
        );
        let codex = set_up(json!({ "id": "c", "kind": "codex", "home": "/h" }));
        assert_eq!(
            codex.terminal_sign_in().unwrap().unwrap(),
            format!("{} --acp-codex-login --agent=c --login", exe.display())
        );
        let goose = set_up(json!({ "id": "g", "kind": "goose" }));
        assert_eq!(
            goose.terminal_sign_in().unwrap().unwrap(),
            format!("{} --acp-goose-login --agent=g --login", exe.display())
        );
        let antigravity = set_up(json!({ "id": "a", "kind": "antigravity" }));
        assert_eq!(
            antigravity.terminal_sign_in().unwrap().unwrap(),
            format!(
                "{} --acp-antigravity-login --agent=a --login",
                exe.display()
            )
        );
    }

    #[test]
    fn qwen_code_s_terminal_sign_in_names_no_method_so_its_first_is_run() {
        let exe = std::env::current_exe().unwrap();
        let qwen = set_up(json!({ "id": "q", "kind": "qwen" }));
        let line = qwen.terminal_sign_in().unwrap().unwrap();
        assert_eq!(
            line,
            format!("{} --acp-qwen-login --agent=q", exe.display())
        );
        let started = args(&["adroit-chat", QWEN_LOGIN, "--agent=q"]);
        assert_eq!(qwen_login(&started), Some(None));
    }

    #[test]
    fn a_kind_with_no_terminal_sign_in_has_no_command_line() {
        for kind in ["gemini", "opencode"] {
            assert_eq!(by_itself(kind).terminal_sign_in().unwrap(), None, "{kind}");
        }
        let pi = set_up(json!({ "id": "p", "kind": "pi", "model": "m" }));
        assert_eq!(pi.terminal_sign_in().unwrap(), None);
    }

    #[tokio::test]
    async fn only_claude_code_and_codex_say_whether_they_are_signed_in() {
        for kind in ["gemini", "qwen", "opencode", "goose", "antigravity"] {
            assert_eq!(by_itself(kind).sign_in().await, None, "{kind}");
        }
        let pi = set_up(json!({ "id": "p", "kind": "pi", "model": "m" }));
        assert_eq!(pi.sign_in().await, None);
        let acp = set_up(json!({ "id": "a", "kind": "acp", "command": ["agent"] }));
        assert_eq!(acp.sign_in().await, None);
    }

    /// A Qwen Code at `path` that advertises the terminal sign-ins
    /// `--auth-type=first` and `--auth-type=second`, and prints the
    /// arguments it is run with otherwise.
    #[cfg(unix)]
    fn fake_qwen(path: &std::path::Path) {
        let methods = r#"[{"id":"first","name":"First","_meta":{"type":"terminal","args":["--auth-type=first"]}},{"id":"second","name":"Second","_meta":{"type":"terminal","args":["--auth-type=second"]}}]"#;
        script(
            path,
            &format!(
                "[ \"$1\" = --acp ] || {{ echo \"$@\"; exit 0; }}\nread -r line\necho '{{\"jsonrpc\":\"2.0\",\"id\":0,\"result\":{{\"protocolVersion\":1,\"authMethods\":{methods}}}}}'\ncat > /dev/null"
            ),
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_qwen_code_sign_in_runs_the_method_it_names_or_else_the_first_qwen_code_advertises() {
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("qwen");
        fake_qwen(&program);
        let config = set_up(json!({ "id": "q", "kind": "qwen", "program": program })).qwen_config();
        let named = qwen_login_command(&config, Some("second")).await.unwrap();
        assert_eq!(named.args, ["--auth-type=second"]);
        let first = qwen_login_command(&config, None).await.unwrap();
        assert_eq!(first.program, program);
        assert_eq!(first.args, ["--auth-type=first"]);
    }

    #[test]
    fn a_terminal_sign_in_carries_nothing_the_agent_is_set_up_with_but_its_id() {
        let secret = set_up(json!({
            "id": "work", "kind": "claude", "configDir": "/secret-folder",
            "program": "/secret-program", "args": ["--secret-arg"],
            "env": { "ANTHROPIC_API_KEY": "sk-secret-value" }
        }));
        let line = secret.terminal_sign_in().unwrap().unwrap();
        for value in [
            "sk-secret-value",
            "ANTHROPIC_API_KEY",
            "/secret-folder",
            "/secret-program",
            "--secret-arg",
        ] {
            assert!(!line.contains(value), "{line} holds {value}");
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn claude_code_s_sign_in_is_read_from_its_program_in_its_account() {
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("claude");
        // Signed in only in the configuration folder `/work`.
        script(
            &program,
            "[ \"$CLAUDE_CONFIG_DIR\" = /work ] && echo '{\"loggedIn\":true}' || echo '{\"loggedIn\":false}'",
        );
        let at = |dir: &str| {
            set_up(json!({ "id": "w", "kind": "claude", "configDir": dir, "program": program }))
        };
        assert_eq!(at("/work").sign_in().await, Some(SignIn::SignedIn));
        assert_eq!(at("/home").sign_in().await, Some(SignIn::SignedOut));
        let missing = set_up(json!({ "id": "w", "kind": "claude", "program": "/no/such/claude" }));
        assert_eq!(missing.sign_in().await, Some(SignIn::Unknown));
        assert_eq!(by_itself("goose").sign_in().await, None);
    }

    #[test]
    fn codex_is_signed_out_only_when_it_says_it_has_no_account() {
        use acp_adapter::usage::{AccountUsage, UsageError};
        let read = AccountUsage {
            agent: "codex".into(),
            account: None,
            limits: Vec::new(),
        };
        assert_eq!(codex_sign_in(Ok(read)), SignIn::SignedIn);
        assert_eq!(
            codex_sign_in(Err(UsageError::Failed("Codex is not signed in".into()))),
            SignIn::SignedOut
        );
        assert_eq!(
            codex_sign_in(Err(UsageError::Failed("could not run codex".into()))),
            SignIn::Unknown
        );
    }

    #[test]
    fn an_agent_is_named_by_its_name_or_else_by_its_kind() {
        let named = set_up(json!({ "id": "w", "kind": "codex", "name": "Codex (work)" }));
        assert_eq!(named.label(), "Codex (work)");
        assert_eq!(by_itself("codex").label(), "Codex");
    }

    #[test]
    fn a_program_s_sign_in_runs_it_again_with_the_arguments_it_was_started_with() {
        let spec = set_up(json!({
            "id": "a", "kind": "acp", "command": ["/usr/bin/node", "/opt/agent.js"], "args": ["--acp"]
        }));
        assert_eq!(
            spec.terminal_invocation().unwrap(),
            Invocation {
                program: "/usr/bin/node".into(),
                args: vec!["/opt/agent.js".into(), "--acp".into()],
            }
        );
        let elsewhere = set_up(json!({
            "id": "a", "kind": "acp", "command": ["node", "agent.js"], "program": "/opt/node"
        }));
        assert_eq!(
            elsewhere.terminal_invocation().unwrap().program,
            PathBuf::from("/opt/node")
        );
    }

    #[test]
    fn an_in_process_agent_s_sign_in_runs_this_program_with_the_method_s_arguments_alone() {
        for kind in ["codex", "qwen"] {
            assert_eq!(
                by_itself(kind).terminal_invocation().unwrap(),
                Invocation {
                    program: std::env::current_exe().unwrap(),
                    args: vec![],
                }
            );
        }
    }

    #[test]
    fn each_kind_acp_adapter_runs_is_named_as_it_is_known() {
        let names = ["gemini", "opencode", "goose", "qwen"].map(|kind| by_itself(kind).label());
        assert_eq!(names, ["Gemini CLI", "OpenCode", "Goose", "Qwen Code"]);
    }

    #[test]
    fn claude_runs_as_it_is_set_up_with_what_the_command_line_adds() {
        let mut spec = set_up(json!({
            "id": "work", "kind": "claude", "configDir": "/c/work", "program": "/opt/claude",
            "args": ["--verbose"], "env": { "B": "2", "A": "1" }
        }));
        spec.model = Some("opus".into());
        spec.permission_mode = Some("plan".into());
        spec.permission_helper = args(&["helper"]);
        let config = spec.claude_config();
        assert_eq!(config.program, PathBuf::from("/opt/claude"));
        assert_eq!(config.config_dir, Some("/c/work".into()));
        assert_eq!(config.args, ["--verbose"]);
        assert_eq!(
            config.env,
            env(&[("CLAUDE_CODE_ARTIFACT", "1"), ("A", "1"), ("B", "2")])
        );
        assert_eq!(config.model.as_deref(), Some("opus"));
        assert_eq!(config.permission_mode.as_deref(), Some("plan"));
        assert_eq!(config.permission_helper, args(&["helper"]));
        let methods = serde_json::to_value(&config.login_methods).unwrap();
        assert_eq!(methods[0]["args"][0], CLAUDE_LOGIN);
        assert_eq!(methods[0]["args"][1], "--agent=work");
    }

    #[test]
    fn claude_offers_its_artifact_tool_unless_the_agent_s_environment_says_otherwise() {
        assert_eq!(
            by_itself("claude").claude_config().env,
            env(&[("CLAUDE_CODE_ARTIFACT", "1")])
        );
        let off = set_up(json!({
            "id": "w", "kind": "claude", "env": { "CLAUDE_CODE_ARTIFACT": "0" }
        }));
        assert_eq!(
            off.claude_config().env,
            env(&[("CLAUDE_CODE_ARTIFACT", "0")])
        );
    }

    #[test]
    fn codex_runs_in_the_home_it_is_set_up_with() {
        let spec = set_up(json!({
            "id": "c2", "kind": "codex", "home": "/h/codex-2", "env": { "OPENAI_BASE_URL": "x" }
        }));
        let config = spec.codex_config();
        assert_eq!(config.home, Some("/h/codex-2".into()));
        assert_eq!(config.env, env(&[("OPENAI_BASE_URL", "x")]));
        let methods = serde_json::to_value(&config.login_methods).unwrap();
        assert_eq!(
            methods[0]["args"],
            json!([CODEX_LOGIN, "--agent=c2", "--login"])
        );
        assert_eq!(by_itself("codex").codex_config().home, None);
    }

    #[test]
    fn a_path_set_up_from_the_home_folder_is_taken_there() {
        let Some(home) = dirs::home_dir() else {
            return;
        };
        let spec = set_up(json!({ "id": "w", "kind": "claude", "configDir": "~/.claude-work" }));
        assert_eq!(
            spec.claude_config().config_dir,
            Some(home.join(".claude-work"))
        );
    }

    #[test]
    fn every_agent_acp_adapter_runs_takes_the_environment_it_is_set_up_with() {
        let set = |kind: serde_json::Value| {
            let mut agent = kind;
            agent["id"] = json!("a");
            agent["env"] = json!({ "K": "v" });
            set_up(agent)
        };
        let k = env(&[("K", "v")]);
        assert_eq!(set(json!({ "kind": "gemini" })).gemini_config().env, k);
        assert_eq!(set(json!({ "kind": "opencode" })).opencode_config().env, k);
        assert_eq!(set(json!({ "kind": "goose" })).goose_config().env, k);
        assert_eq!(set(json!({ "kind": "qwen" })).qwen_config().env, k);
        assert_eq!(
            set(json!({ "kind": "pi", "model": "m" })).pi_config().env,
            k
        );
    }

    #[test]
    fn a_model_is_passed_on_as_the_agent_takes_it_the_command_line_s_first() {
        let gemini = set_up(
            json!({ "id": "g", "kind": "gemini", "model": "gemini-2.5-pro", "args": ["--debug"] }),
        );
        assert_eq!(
            gemini.gemini_config().args,
            ["--model", "gemini-2.5-pro", "--debug"]
        );
        let mut qwen = set_up(json!({ "id": "q", "kind": "qwen", "model": "a" }));
        qwen.model = Some("qwen3-coder-plus".into());
        assert_eq!(
            qwen.qwen_config().args,
            ["--acp", "--model", "qwen3-coder-plus"]
        );
        let pi = set_up(json!({ "id": "p", "kind": "pi", "model": "openai/gpt-5.5" }));
        assert_eq!(pi.pi_config().model.as_deref(), Some("openai/gpt-5.5"));
        assert!(by_itself("gemini").gemini_config().args.is_empty());
    }

    #[test]
    fn antigravity_runs_acp_with_its_program_arguments_environment_and_terminal_login() {
        let spec = set_up(json!({
            "id": "work", "kind": "antigravity", "program": "/opt/agy",
            "args": ["--sandbox"], "env": { "ACCOUNT": "work" }
        }));
        let config = spec.antigravity_config();
        assert_eq!(config.program, PathBuf::from("/opt/agy"));
        assert_eq!(config.args, ["acp", "--sandbox"]);
        assert_eq!(config.env, env(&[("ACCOUNT", "work")]));
        assert_eq!(
            config.login_methods[0].args,
            [ANTIGRAVITY_LOGIN, "--agent=work", "--login"]
        );
        let agents = |id: &str| (id == "work").then(|| spec.agent.clone());
        let login = antigravity_login(
            &args(&["app", ANTIGRAVITY_LOGIN, "--agent=work", "--login"]),
            agents,
        )
        .unwrap();
        assert_eq!(login.get_program(), config.program.as_os_str());
        assert_eq!(
            login.get_args().collect::<Vec<_>>(),
            ["acp", "--sandbox", "--login"]
        );
        let env = login
            .get_envs()
            .map(|(key, value)| (key.to_owned(), value.unwrap().to_owned()))
            .collect::<Vec<_>>();
        assert_eq!(env, config.env);
    }

    #[test]
    fn pi_with_no_model_of_the_user_s_leaves_it_to_pi() {
        let pi = AgentSpec::new(Agent {
            kind: Kind::Pi {
                model: String::new(),
            },
            ..Agent::by_itself("goose").unwrap()
        });
        assert_eq!(pi.pi_config().model, None);
    }

    #[test]
    fn a_program_started_otherwise_runs_no_login() {
        let started = args(&["adroit-chat", "claude", "--login=openai"]);
        let unread = |id: &str| -> Option<Agent> { panic!("{id} was looked up") };
        assert_eq!(run_claude_login(&started, unread).unwrap(), None);
        assert_eq!(run_codex_login(&started, unread).unwrap(), None);
        assert_eq!(run_goose_login(&started, unread).unwrap(), None);
        assert_eq!(run_qwen_login(&started, unread).unwrap(), None);
        assert_eq!(run_antigravity_login(&started, unread).unwrap(), None);
        let markers = [
            CLAUDE_LOGIN,
            CODEX_LOGIN,
            GOOSE_LOGIN,
            QWEN_LOGIN,
            ANTIGRAVITY_LOGIN,
            PERMISSION_TOOL,
        ];
        let distinct: std::collections::BTreeSet<_> = markers.iter().collect();
        assert_eq!(distinct.len(), markers.len());
    }

    #[test]
    fn a_sign_in_runs_the_login_of_the_agent_it_names_as_it_is_set_up() {
        let agents = set_up_as(json!([
            { "id": "work", "kind": "claude", "configDir": "/c/work", "env": { "A": "1" } },
            { "id": "c2", "kind": "codex", "home": "/h/c2" },
            { "id": "g", "kind": "goose", "env": { "GOOSE_PROVIDER": "openai" } }
        ]));
        let claude = claude_login(
            &args(&[
                "adroit-chat",
                CLAUDE_LOGIN,
                "--agent=work",
                "--login",
                "--console",
            ]),
            &agents,
        )
        .unwrap();
        assert_eq!(claude.program, PathBuf::from("claude"));
        assert_eq!(claude.args, ["auth", "login", "--console"]);
        assert_eq!(
            claude.env,
            env(&[
                ("CLAUDE_CODE_ARTIFACT", "1"),
                ("A", "1"),
                ("CLAUDE_CONFIG_DIR", "/c/work")
            ])
        );
        let codex = codex_login(
            &args(&[
                "adroit-chat",
                CODEX_LOGIN,
                "--agent=c2",
                "--login",
                "--device-auth",
            ]),
            &agents,
        )
        .unwrap();
        assert_eq!(codex.args, ["login", "--device-auth"]);
        assert_eq!(codex.env, env(&[("CODEX_HOME", "/h/c2")]));
        let goose = goose_login(
            &args(&["adroit-chat", GOOSE_LOGIN, "--agent=g", "--login"]),
            &agents,
        )
        .unwrap();
        assert_eq!(goose.args, ["configure"]);
        assert_eq!(goose.env, env(&[("GOOSE_PROVIDER", "openai")]));
    }

    #[test]
    fn a_sign_in_for_an_agent_no_longer_set_up_signs_in_the_kind_as_it_runs_by_itself() {
        let agents = set_up_as(json!([{ "id": "work", "kind": "codex", "home": "/h" }]));
        for named in ["--agent=gone", "--agent=work"] {
            let login = claude_login(
                &args(&["adroit-chat", CLAUDE_LOGIN, named, "--login"]),
                &agents,
            )
            .unwrap();
            assert_eq!(login.args, ["auth", "login", "--claudeai"], "{named}");
            assert_eq!(login.env, env(&[("CLAUDE_CODE_ARTIFACT", "1")]), "{named}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_login_a_sign_in_runs_sees_the_agent_s_environment() {
        let dir = tempfile::tempdir().unwrap();
        let seen = dir.path().join("seen");
        let program = dir.path().join("claude");
        script(
            &program,
            &format!(
                "echo \"$@\" > '{0}'\necho \"dir=$CLAUDE_CONFIG_DIR mark=$MARK\" >> '{0}'",
                seen.display()
            ),
        );
        let agents = set_up_as(json!([{
            "id": "work", "kind": "claude", "configDir": "/c/work",
            "program": program, "env": { "MARK": "set up" }
        }]));
        let login = claude_login(
            &args(&["adroit-chat", CLAUDE_LOGIN, "--agent=work", "--login"]),
            &agents,
        )
        .unwrap();
        assert_eq!(run_login(login).unwrap(), Some(0));
        assert_eq!(
            std::fs::read_to_string(&seen).unwrap(),
            "auth login --claudeai\ndir=/c/work mark=set up\n"
        );
    }

    #[test]
    fn qwen_s_terminal_sign_ins_start_this_program_with_the_qwen_login_marker() {
        let spec = set_up(json!({ "id": "q", "kind": "qwen" }));
        assert_eq!(
            spec.qwen_config().login_prefix,
            Some(vec![QWEN_LOGIN.to_string(), "--agent=q".to_string()])
        );
        let started = args(&["adroit-chat", QWEN_LOGIN, "--agent=q", "--login=openai"]);
        assert_eq!(qwen_login(&started), Some(Some("openai".to_string())));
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
                mcp_servers: false,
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

    /// An agent that tells the options a session would start with: its model,
    /// named for the folder and the session it was asked about.
    struct Offering;

    impl acp_adapter::Backend for Offering {
        fn info(&self) -> acp_adapter::adapter::AgentInfo {
            Listing {
                lists: false,
                forks: false,
            }
            .info()
        }

        fn supports_options(&self) -> bool {
            true
        }

        fn session_options(
            &self,
            request: acp_adapter::acp::v1::schema::SessionOptionsRequest,
        ) -> acp_adapter::acp::BoxFuture<
            'static,
            Result<Vec<acp_adapter::acp::v1::schema::SessionConfigOption>, acp_adapter::acp::Error>,
        > {
            let asked = serde_json::to_value(&request).unwrap();
            let value = format!("{} {}", asked["cwd"], asked["sessionId"]);
            Box::pin(async move {
                Ok(vec![
                    serde_json::from_value(json!({
                        "id": "model", "name": "Model", "type": "select",
                        "currentValue": value, "options": [{ "value": value, "name": "M" }],
                    }))
                    .unwrap(),
                ])
            })
        }

        fn open(
            &self,
            open: acp_adapter::adapter::Open,
        ) -> acp_adapter::acp::BoxFuture<
            'static,
            Result<acp_adapter::adapter::Opened, acp_adapter::acp::Error>,
        > {
            Listing {
                lists: false,
                forks: false,
            }
            .open(open)
        }
    }

    #[tokio::test]
    async fn an_agent_tells_the_options_a_session_would_start_with_where_and_for_which() {
        for (resume, asked) in [(None, "\"/work\" null"), (Some("s1"), "\"/work\" \"s1\"")] {
            let agent = acp_adapter::Adapter::new(Offering);
            let options = options_over_acp(agent, "/work".into(), resume.map(Into::into))
                .await
                .unwrap()
                .unwrap();
            assert_eq!(options[0]["configId"], "model");
            assert_eq!(options[0]["currentValue"], asked);
        }
    }

    #[tokio::test]
    async fn an_agent_that_does_not_tell_its_options_before_a_session_has_none() {
        let agent = acp_adapter::Adapter::new(Listing {
            lists: true,
            forks: true,
        });
        let options = options_over_acp(agent, "/work".into(), None).await;
        assert_eq!(options.unwrap(), None);
        assert_eq!(
            by_itself("gemini").session_options("/work").await.unwrap(),
            None
        );
    }

    #[test]
    fn the_options_picked_for_a_session_stand_over_the_agent_s_defaults() {
        let mut spec = set_up(json!({
            "id": "c", "kind": "claude", "defaults": { "model": "opus", "mode": "plan" }
        }));
        spec.options = BTreeMap::from([("model".into(), "sonnet".into())]);
        assert_eq!(
            spec.starting_options(),
            BTreeMap::from([
                ("mode".into(), "plan".into()),
                ("model".into(), "sonnet".into())
            ])
        );
    }

    #[test]
    fn the_options_are_read_again_for_a_listed_model_the_session_is_set_to() {
        let options = json!([{
            "configId": "model", "type": "select", "currentValue": "opus",
            "options": [{ "value": "default" }, { "value": "opus" }, { "value": "haiku" }]
        }]);
        let starting = |model: &str| BTreeMap::from([("model".to_string(), model.to_string())]);
        assert_eq!(
            other_model(&options, &starting("haiku")),
            Some("haiku".into())
        );
        for model in ["opus", "gone", "default"] {
            assert_eq!(other_model(&options, &starting(model)), None, "{model}");
        }
        assert_eq!(other_model(&options, &BTreeMap::new()), None);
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
        let agent = set_up(json!({ "id": "a", "kind": "acp", "command": ["/no/such/agent"] }));
        let chat = agent.start(dir.path().into()).unwrap();
        let waited = tokio::time::timeout(std::time::Duration::from_secs(10), chat.info()).await;
        assert!(
            waited
                .expect("the session says, one way or the other")
                .is_err()
        );
    }

    /// An `acp` agent whose program writes the folder it started in to
    /// `mark` and exits, in a temporary folder that also holds `work`.
    #[cfg(unix)]
    struct Marking {
        dir: tempfile::TempDir,
        spec: AgentSpec,
    }

    #[cfg(unix)]
    impl Marking {
        fn new(body: &str) -> Self {
            let dir = tempfile::tempdir().unwrap();
            std::fs::create_dir(dir.path().join("work")).unwrap();
            let program = dir.path().join("agent");
            script(
                &program,
                &format!("pwd -P > '{}'\n{body}", dir.path().join("mark").display()),
            );
            let spec = set_up(json!({ "id": "a", "kind": "acp", "command": [program] }));
            Self { dir, spec }
        }

        fn work(&self) -> PathBuf {
            self.dir.path().join("work")
        }

        /// The folder the program started in, as it wrote it.
        fn started_in(&self) -> PathBuf {
            let mark = std::fs::read_to_string(self.dir.path().join("mark")).unwrap();
            PathBuf::from(mark.trim_end())
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_connected_to_in_a_folder_starts_its_program_there() {
        let agent = Marking::new("");
        let _ = listed_over_acp(agent.spec.connection_in(agent.work()), None).await;
        assert_eq!(agent.started_in(), agent.work().canonicalize().unwrap());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_connected_to_without_a_folder_starts_its_program_where_this_one_runs() {
        let agent = Marking::new("");
        let _ = listed_over_acp(agent.spec.connection(), None).await;
        assert_eq!(
            agent.started_in(),
            std::env::current_dir().unwrap().canonicalize().unwrap()
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_asked_for_its_sessions_in_a_folder_starts_its_program_there() {
        let agent = Marking::new("");
        let _ = agent.spec.session_list(agent.work()).await;
        assert_eq!(agent.started_in(), agent.work().canonicalize().unwrap());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_starts_its_program_in_the_folder_its_session_works_in() {
        let agent = Marking::new("");
        let chat = agent.spec.clone().start(agent.work()).unwrap();
        let waited = tokio::time::timeout(std::time::Duration::from_secs(10), chat.info()).await;
        assert!(
            waited
                .expect("the session says, one way or the other")
                .is_err()
        );
        assert_eq!(agent.started_in(), agent.work().canonicalize().unwrap());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_s_program_ends_with_its_connection_and_what_it_started_with_it() {
        let agent = Marking::new("sleep 100 &\necho $! > started");
        let _ = agent.spec.session_list(agent.work()).await;
        let started = std::fs::read_to_string(agent.work().join("started")).unwrap();
        let pid: i32 = started.trim().parse().unwrap();
        let ended = (0..100).any(|_| {
            // SAFETY: signal 0 only asks whether the process is there.
            let there = unsafe { libc::kill(pid, 0) } == 0;
            if there {
                std::thread::sleep(Duration::from_millis(10));
            }
            !there
        });
        assert!(ended, "{pid} is still running");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_s_program_that_outlives_its_input_is_asked_to_end_before_it_is_ended() {
        // Answers `initialize`, then waits, ignoring that its input ended.
        let agent = Marking::new(
            "trap 'echo > terminated; exit 0' TERM
read -r line
id=${line#*\\\"id\\\":}; id=${id%%[,\\}]*}
echo \"{\\\"jsonrpc\\\":\\\"2.0\\\",\\\"id\\\":$id,\\\"result\\\":{\\\"protocolVersion\\\":1}}\"
while :; do sleep 0.1; done",
        );
        let listed = agent.spec.session_list(agent.work()).await;
        assert_eq!(listed.unwrap().sessions, []);
        assert!(agent.work().join("terminated").exists());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_s_connection_ends_soon_after_its_program_stops_writing_and_reading() {
        let agent = Marking::new("exec >&-\nsleep 100");
        let program = agent.spec.acp_program(Some(agent.work()));
        let told = Client.v1().connect_with(program, async |cx| {
            // More than a pipe holds, so writing it waits on a reader.
            let notice = acp_adapter::acp::v1::schema::CancelNotification::new("x".repeat(1 << 20));
            cx.send_notification(notice)?;
            Ok(())
        });
        let ended = tokio::time::timeout(Duration::from_secs(10), told).await;
        assert!(ended.is_ok(), "the connection is still writing");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_whose_program_fails_says_how_with_what_it_wrote_to_stderr() {
        let agent = Marking::new("echo 'no such model' >&2\nexit 3");
        let error = agent.spec.session_list(agent.work()).await.unwrap_err();
        let data = error.data.map(|data| data.to_string()).unwrap_or_default();
        assert!(data.contains("no such model"), "{data}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_acp_agent_whose_output_ends_before_it_fails_still_says_how() {
        let agent = Marking::new("echo 'no such model' >&2\nexec >&-\nsleep 0.2\nexit 3");
        let error = agent.spec.session_list(agent.work()).await.unwrap_err();
        let data = error.data.map(|data| data.to_string()).unwrap_or_default();
        assert!(data.contains("no such model"), "{data}");
    }

    #[tokio::test]
    async fn gemini_cli_lists_no_sessions_and_is_not_started_to_say_so() {
        let spec = by_itself("gemini");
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
