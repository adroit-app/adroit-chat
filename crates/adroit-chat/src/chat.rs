//! The ACP client the Chat reaches an agent through: it runs the agent
//! in-process, opens one session, and relays between it and the webview.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use acp_adapter::acp::v1::schema::{
    AuthStatusUpdateNotification, AuthenticateRequest, CancelNotification,
    CreateElicitationRequest, ForkSessionRequest, InitializeRequest, NewSessionRequest,
    RequestPermissionRequest, SessionId, SessionNotification, SetSessionConfigOptionRequest,
};
use acp_adapter::acp::{Client, ConnectTo, RequestCancellation};
use acp_adapter::adapter::ext::{
    QueueChangedNotification, QueueDeliverRequest, QueueRemoveRequest,
    UsageLimitsChangedNotification,
};
use acp_adapter::adapter::{Delivery, Redelivery};
use agent_client_protocol::JsonRpcNotification;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot, watch};

use crate::bridge::{self, Asks, ToUi, UiError};
use crate::terminal::Invocation;

/// What the Chat shows of the session before it is sent anything.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub session_id: String,
    pub cwd: PathBuf,
    /// The agent's name and title, as it introduced itself.
    pub agent: Value,
    /// The agent side is acp-adapter's own, with its held-prompt extensions.
    pub extensions: bool,
    /// The session could not open until the user signs in; it opens on
    /// [`Chat::authenticate`].
    pub sign_in_required: bool,
    /// The ways to sign in the agent offers (ACP's `authMethods`).
    pub auth_methods: Value,
    /// The ACP version the agent speaks to the Chat: 2, or 1 for an agent
    /// that speaks only v1.
    pub protocol: u8,
    /// What acp-adapter says of the ACP it speaks (`_meta.acpAdapter.acp`:
    /// its protocols, v2 revision and SDK); null from another agent.
    pub acp: Value,
    /// Prompts may carry images: the agent said so in its prompt capabilities.
    pub images: bool,
    /// The session can be renamed (`session/set_title`): the agent said so.
    pub can_set_title: bool,
    /// The session's config options (ACP's `configOptions`), as the
    /// response that opened it gave them; null when it gave none.
    pub config_options: Value,
    /// The session's modes (ACP v1's `modes`), as the response that opened
    /// it gave them; null from a v2 agent or one that gave none.
    pub modes: Value,
    /// What acp-adapter delivers a prompt sent during a turn as
    /// (`_meta.acpAdapter.delivery`: `now` and `next` each as what, and
    /// whether the agent gives back a prompt it was given); null from
    /// another agent.
    pub delivery: Value,
    /// The agent is given a prompt's context apart from the user's message,
    /// as acp-adapter says in `_meta.acpAdapter.context`; false from another
    /// agent, which is sent none.
    pub context: bool,
    /// The agent tells what fills its context window
    /// ([`Chat::read_context`]), as acp-adapter says in
    /// `_meta.acpAdapter.contextBreakdown`.
    pub context_breakdown: bool,
    /// The agent tells its MCP servers and changes them
    /// ([`Chat::mcp_servers`]), as acp-adapter says in
    /// `_meta.acpAdapter.mcp`.
    pub mcp: bool,
}

/// acp-adapter's request for what fills a session's context window, which
/// only an agent on ACP v2 is asked.
pub(crate) const READ_CONTEXT: &str = "_acp-adapter/session/context";

/// What the agent of a session does that no update tells of yet, as
/// acp-adapter tells it. The page reads the activity itself, so a kind of it
/// this crate does not know passes as it came.
#[derive(Clone, Debug, Serialize, Deserialize, JsonRpcNotification)]
#[notification(method = "_acp-adapter/session/activity")]
#[serde(rename_all = "camelCase")]
pub(crate) struct ActivityNotification {
    pub session_id: String,
    #[serde(default)]
    pub activity: Value,
}

/// acp-adapter's requests for the agent's MCP servers and a change to one,
/// which only an agent on ACP v2 is asked.
pub(crate) const MCP_SERVERS: &str = "_acp-adapter/session/mcp";
pub(crate) const CHANGE_MCP_SERVER: &str = "_acp-adapter/session/mcp/change";

/// Where messages for the webview go once it is attached.
pub type Sink = Arc<dyn Fn(ToUi) + Send + Sync>;

pub(crate) enum Command {
    Prompt {
        prompt: Value,
        meta: Option<Value>,
        /// v2's own `idempotencyKey`; v1 carries it in `_meta`.
        idempotency_key: Option<String>,
        reply: oneshot::Sender<Result<Value, UiError>>,
    },
    Cancel,
    Authenticate {
        method_id: String,
        /// The request's `_meta`, which may hold a key the user typed:
        /// dropped once sent.
        meta: Option<Value>,
        reply: oneshot::Sender<Result<SessionInfo, UiError>>,
    },
    QueueRemove {
        prompt_id: String,
        reply: oneshot::Sender<Result<bool, UiError>>,
    },
    QueueDeliver {
        prompt_id: String,
        delivery: Delivery,
        reply: oneshot::Sender<Result<Redelivery, UiError>>,
    },
    /// Ends the session (`session/close`) and the connection with it.
    Close {
        reply: oneshot::Sender<Result<(), UiError>>,
    },
    /// Signs the agent out (`auth/logout`).
    Logout {
        reply: oneshot::Sender<Result<(), UiError>>,
    },
    /// Renames the session (`session/set_title`).
    SetTitle {
        title: String,
        reply: oneshot::Sender<Result<(), UiError>>,
    },
    /// Reads what fills the session's context window
    /// (`_acp-adapter/session/context`).
    ReadContext {
        reply: oneshot::Sender<Result<Value, UiError>>,
    },
    /// Asks about the agent's MCP servers: `method` with `params` beside the
    /// session's id.
    Mcp {
        method: &'static str,
        params: Value,
        reply: oneshot::Sender<Result<Value, UiError>>,
    },
    /// Sets one of the session's config options (`session/set_config_option`)
    /// to a value id, or to true or false.
    SetConfigOption {
        config_id: String,
        value: Value,
        reply: oneshot::Sender<Result<Value, UiError>>,
    },
}

/// Messages for the webview, held until it attaches.
#[derive(Default)]
struct Outbox {
    sink: Option<Sink>,
    held: Vec<ToUi>,
}

pub(crate) struct Shared {
    outbox: Mutex<Outbox>,
    asks: Mutex<Asks>,
}

impl Shared {
    /// Sends `message` to the page, or holds it until the page attaches. The
    /// outbox stays locked while a message is handed over, so messages reach
    /// the page in the order they were emitted, the held ones first.
    pub(crate) fn emit(&self, message: ToUi) {
        let Ok(mut outbox) = self.outbox.lock() else {
            return;
        };
        match &outbox.sink {
            Some(sink) => sink(message),
            None => outbox.held.push(message),
        }
    }

    fn attach(&self, sink: Sink) {
        let mut outbox = self.outbox.lock().expect("the outbox");
        for message in std::mem::take(&mut outbox.held) {
            sink(message);
        }
        outbox.sink = Some(sink);
    }

    pub(crate) fn ask(&self) -> (u64, oneshot::Receiver<Option<Value>>) {
        self.asks.lock().expect("the asks").ask()
    }

    /// The page's answer to ask `id`, or none once the agent withdraws the
    /// ask: the page is then told, and its answer is no longer taken.
    pub(crate) async fn answer_of(
        &self,
        id: u64,
        mut answered: oneshot::Receiver<Option<Value>>,
        withdrawn: RequestCancellation,
    ) -> Option<Value> {
        tokio::select! {
            biased;
            answer = &mut answered => answer.ok().flatten(),
            () = withdrawn.cancelled() => {
                if self.asks.lock().expect("the asks").withdraw(id) {
                    self.emit(ToUi::Withdrawn { id });
                    None
                } else {
                    answered.await.ok().flatten()
                }
            }
        }
    }
}

/// How the Chat's session opens.
#[derive(Clone, Debug)]
pub(crate) enum Opening {
    /// A new session.
    New,
    /// Continues the agent's session of this id (`session/resume`).
    Resume(String),
    /// Opens a copy of the agent's session of this id (`session/fork`).
    Fork(String),
}

/// Config option values by id, set on a session once it opens where the
/// agent offers them.
pub(crate) type Defaults = std::collections::BTreeMap<String, String>;

/// What an agent that does not advertise `session/fork` is refused.
pub(crate) fn cannot_fork() -> acp_adapter::acp::Error {
    acp_adapter::acp::Error::new(-32601, "the agent does not fork sessions")
}

/// One agent's session, run in-process, as the webview reaches it. Cheap to
/// clone; the agent stops when the last clone is dropped.
#[derive(Clone)]
pub struct Chat {
    commands: mpsc::UnboundedSender<Command>,
    shared: Arc<Shared>,
    info: watch::Receiver<Option<Result<SessionInfo, UiError>>>,
    /// The command a terminal sign-in method runs again, with what it adds.
    terminal_invocation: Option<Invocation>,
}

impl Chat {
    /// Starts `agent` and opens a session in `cwd` on a thread of its own,
    /// so the agent runs whatever runtime the host has. `extensions` says
    /// the agent side is acp-adapter's own, which holds prompts sent during
    /// a turn.
    pub fn start<A>(agent: A, cwd: PathBuf, extensions: bool) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
    {
        Self::run_v1(agent, cwd, extensions, None)
    }

    /// As [`Chat::start`], opening a copy of the agent's session
    /// `session_id` (`session/fork`) instead of a new session: the copy has
    /// an id of its own, and the session forked is left as it is.
    pub fn fork<A>(
        agent: A,
        cwd: PathBuf,
        extensions: bool,
        session_id: String,
    ) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
    {
        Self::run_v1(agent, cwd, extensions, Some(session_id))
    }

    fn run_v1<A>(
        agent: A,
        cwd: PathBuf,
        extensions: bool,
        fork: Option<String>,
    ) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
    {
        Self::launch(move |shared, mut commanded, opened| {
            Box::pin(async move {
                run(
                    agent,
                    cwd,
                    extensions,
                    fork,
                    shared,
                    &mut commanded,
                    &opened,
                )
                .await
            })
        })
    }

    /// Starts the agent `make` gives and speaks ACP v2 to it, opening a
    /// session in `cwd`. An agent that answers with a lower version is
    /// started again and spoken to in v1, without acp-adapter's extensions.
    pub fn start_v2<A, F>(make: F, cwd: PathBuf) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::start_v2_with(make, cwd, Default::default())
    }

    /// As [`Chat::start_v2`], the new session's config options set to
    /// `defaults`, by option id, before it is shown: those the agent does not
    /// offer, a value it does not list and a change it refuses are passed over.
    pub fn start_v2_with<A, F>(
        make: F,
        cwd: PathBuf,
        defaults: std::collections::BTreeMap<String, String>,
    ) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::run_v2(make, cwd, Opening::New, defaults)
    }

    /// As [`Chat::start_v2`], continuing the agent's session `session_id`
    /// (`session/resume`): its history is replayed to the webview before
    /// the session takes a prompt.
    pub fn resume_v2<A, F>(make: F, cwd: PathBuf, session_id: String) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::resume_v2_with(make, cwd, session_id, Defaults::new())
    }

    /// As [`Chat::resume_v2`], the session's config options set to
    /// `defaults` as [`Chat::start_v2_with`] sets them.
    pub fn resume_v2_with<A, F>(
        make: F,
        cwd: PathBuf,
        session_id: String,
        defaults: std::collections::BTreeMap<String, String>,
    ) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::run_v2(make, cwd, Opening::Resume(session_id), defaults)
    }

    /// As [`Chat::start_v2`], opening a copy of the agent's session
    /// `session_id` (`session/fork`): the copy has an id of its own, its
    /// history is replayed to the webview before it takes a prompt, and the
    /// session forked is left as it is.
    pub fn fork_v2<A, F>(make: F, cwd: PathBuf, session_id: String) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::fork_v2_with(make, cwd, session_id, Defaults::new())
    }

    /// As [`Chat::fork_v2`], the copy's config options set to `defaults` as
    /// [`Chat::start_v2_with`] sets them.
    pub fn fork_v2_with<A, F>(
        make: F,
        cwd: PathBuf,
        session_id: String,
        defaults: std::collections::BTreeMap<String, String>,
    ) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::run_v2(make, cwd, Opening::Fork(session_id), defaults)
    }

    fn run_v2<A, F>(
        make: F,
        cwd: PathBuf,
        opening: Opening,
        defaults: Defaults,
    ) -> std::io::Result<Self>
    where
        A: ConnectTo<Client> + Send + 'static,
        F: Fn() -> A + Send + 'static,
    {
        Self::launch(move |shared, mut commanded, opened| {
            Box::pin(async move {
                match crate::chat_v2::run(
                    make(),
                    cwd.clone(),
                    opening.clone(),
                    &defaults,
                    shared.clone(),
                    &mut commanded,
                    &opened,
                )
                .await?
                {
                    crate::chat_v2::Ran::Served => Ok(()),
                    crate::chat_v2::Ran::Lower => {
                        tracing::info!("the agent speaks only ACP v1; speaking v1 to it");
                        // v1 forks as v2 does; a session to resume opens new,
                        // as the v1 client resumes none. The defaults are left
                        // out: the v1 client sets no config option on its own.
                        let fork = match opening {
                            Opening::Fork(id) => Some(id),
                            Opening::New | Opening::Resume(_) => None,
                        };
                        run(make(), cwd, false, fork, shared, &mut commanded, &opened).await
                    }
                }
            })
        })
    }

    fn launch<F>(body: F) -> std::io::Result<Self>
    where
        F: FnOnce(
                Arc<Shared>,
                mpsc::UnboundedReceiver<Command>,
                Arc<watch::Sender<Option<Result<SessionInfo, UiError>>>>,
            ) -> std::pin::Pin<
                Box<dyn std::future::Future<Output = Result<(), acp_adapter::acp::Error>>>,
            > + Send
            + 'static,
    {
        let (commands, commanded) = mpsc::unbounded_channel();
        let (opened, info) = watch::channel(None);
        let shared = Arc::new(Shared {
            outbox: Mutex::new(Outbox::default()),
            asks: Mutex::new(Asks::default()),
        });
        let running = shared.clone();
        std::thread::Builder::new()
            .name("adroit-chat-agent".into())
            .spawn(move || {
                let runtime = match tokio::runtime::Builder::new_multi_thread()
                    .enable_all()
                    .build()
                {
                    Ok(runtime) => runtime,
                    Err(error) => {
                        let _ = opened.send(Some(Err(UiError::invalid(error.to_string()))));
                        return;
                    }
                };
                let opened = Arc::new(opened);
                let result = runtime.block_on(body(running.clone(), commanded, opened.clone()));
                if let Err(error) = &result
                    && opened.borrow().is_none()
                {
                    let _ = opened.send(Some(Err(UiError::from_acp(error))));
                }
                if let Err(error) = &result {
                    let error = UiError::from_acp(error);
                    tracing::debug!(
                        code = error.code,
                        message = %error.message,
                        data = %error.data.unwrap_or_default(),
                        "the connection to the agent ended in error"
                    );
                }
                running.asks.lock().expect("the asks").drop_all();
                running.emit(ToUi::Closed {
                    error: result.err().map(|error| error.to_string()),
                });
            })?;
        Ok(Self {
            commands,
            shared,
            info,
            terminal_invocation: None,
        })
    }

    /// The command the agent was started as, which its terminal sign-in
    /// methods run again with what they add.
    pub fn with_terminal_invocation(mut self, invocation: Invocation) -> Self {
        self.terminal_invocation = Some(invocation);
        self
    }

    /// The command line a terminal sign-in method `method_id` runs; none for
    /// another method, or before the agent has said its methods.
    pub fn terminal_command(&self, method_id: &str) -> Option<String> {
        let info = self.info.borrow().clone()?.ok()?;
        let method = crate::bridge::terminal_method(&info.auth_methods, method_id)?;
        Some(self.terminal_invocation.as_ref()?.line(&method))
    }

    /// The session, once it is open; the error when it could not be.
    pub async fn info(&self) -> Result<SessionInfo, UiError> {
        let mut info = self.info.clone();
        let opened = info
            .wait_for(Option::is_some)
            .await
            .map_err(|_| UiError::closed())?;
        opened.clone().expect("waited for")
    }

    /// Sends every message for the webview to `sink` from now on, after the
    /// ones held until now.
    pub fn attach(&self, sink: Sink) {
        self.shared.attach(sink);
    }

    /// `session/prompt`: resolves with the response when its turn ends.
    pub async fn prompt(
        &self,
        prompt: Value,
        meta: Option<Value>,
        idempotency_key: Option<String>,
    ) -> Result<Value, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::Prompt {
                prompt,
                meta,
                idempotency_key,
                reply,
            })
            .map_err(|_| UiError::closed())?;
        logged(
            "session/prompt",
            replied.await.map_err(|_| UiError::closed())?,
        )
    }

    /// Signs in with `method_id`: ACP's `authenticate` for a method the agent
    /// handles, nothing more for one the user ran in a terminal. Then opens
    /// the session if it is not open yet, and resolves with it.
    pub async fn authenticate(&self, method_id: String) -> Result<SessionInfo, UiError> {
        self.authenticate_with_meta(method_id, None).await
    }

    /// [`Chat::authenticate`] with `meta` as the request's `_meta`, such as
    /// an API key under `api-key` for a method whose `_meta` names one.
    /// `meta` goes to the agent with that one request and is kept nowhere.
    pub async fn authenticate_with_meta(
        &self,
        method_id: String,
        meta: Option<Value>,
    ) -> Result<SessionInfo, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::Authenticate {
                method_id,
                meta,
                reply,
            })
            .map_err(|_| UiError::closed())?;
        logged(
            "authenticate",
            replied.await.map_err(|_| UiError::closed())?,
        )
    }

    /// `session/cancel`.
    pub fn cancel(&self) {
        let _ = self.commands.send(Command::Cancel);
    }

    /// acp-adapter's `_acp-adapter/queue/remove`: whether the held prompt was withdrawn.
    pub async fn queue_remove(&self, prompt_id: String) -> Result<bool, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::QueueRemove { prompt_id, reply })
            .map_err(|_| UiError::closed())?;
        logged(
            "_acp-adapter/queue/remove",
            replied.await.map_err(|_| UiError::closed())?,
        )
    }

    /// acp-adapter's `_acp-adapter/queue/deliver`: what became of changing
    /// how the queued prompt reaches the agent.
    pub async fn queue_deliver(
        &self,
        prompt_id: impl Into<String>,
        delivery: Delivery,
    ) -> Result<Redelivery, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::QueueDeliver {
                prompt_id: prompt_id.into(),
                delivery,
                reply,
            })
            .map_err(|_| UiError::closed())?;
        logged(
            "_acp-adapter/queue/deliver",
            replied.await.map_err(|_| UiError::closed())?,
        )
    }

    /// Ends the session (`session/close`) and the agent with it; prompts
    /// sent after are refused. Dropping the last clone does the same.
    pub async fn close(&self) -> Result<(), UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::Close { reply })
            .map_err(|_| UiError::closed())?;
        replied.await.map_err(|_| UiError::closed())?
    }

    /// Renames the session to `title` (`session/set_title`); an agent that
    /// cannot answers that the method is not found.
    pub async fn set_title(&self, title: String) -> Result<(), UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::SetTitle { title, reply })
            .map_err(|_| UiError::closed())?;
        logged(
            "session/set_title",
            replied.await.map_err(|_| UiError::closed())?,
        )
    }

    /// What fills the session's context window, as the agent counts it now
    /// (acp-adapter's `_acp-adapter/session/context`): the window's parts
    /// and their tokens. An agent that cannot tell answers that the method
    /// is not found.
    pub async fn read_context(&self) -> Result<Value, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::ReadContext { reply })
            .map_err(|_| UiError::closed())?;
        logged(READ_CONTEXT, replied.await.map_err(|_| UiError::closed())?)
    }

    /// The agent's MCP servers, as they stand now (acp-adapter's
    /// `_acp-adapter/session/mcp`). An agent that cannot tell answers that
    /// the method is not found.
    pub async fn mcp_servers(&self) -> Result<Value, UiError> {
        self.mcp(MCP_SERVERS, json!({})).await
    }

    /// Changes the MCP server `server` as `change` says: its `action`, and
    /// what comes with it. Resolves with the agent's answer, which holds the
    /// page a sign-in goes on at.
    pub async fn change_mcp_server(
        &self,
        server: impl Into<String>,
        change: Value,
    ) -> Result<Value, UiError> {
        let mut params = change;
        if !params.is_object() {
            return Err(UiError::invalid("a change to an MCP server is an object"));
        }
        params["server"] = Value::String(server.into());
        self.mcp(CHANGE_MCP_SERVER, params).await
    }

    async fn mcp(&self, method: &'static str, params: Value) -> Result<Value, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::Mcp {
                method,
                params,
                reply,
            })
            .map_err(|_| UiError::closed())?;
        logged(method, replied.await.map_err(|_| UiError::closed())?)
    }

    /// Sets the config option `config_id` to `value`, a value id or a
    /// boolean (`session/set_config_option`). Resolves with the agent's
    /// response, every option as it then stands; a change the agent refuses
    /// is the error, with the reason it gave.
    pub async fn set_config_option(
        &self,
        config_id: impl Into<String>,
        value: Value,
    ) -> Result<Value, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::SetConfigOption {
                config_id: config_id.into(),
                value,
                reply,
            })
            .map_err(|_| UiError::closed())?;
        logged(
            "session/set_config_option",
            replied.await.map_err(|_| UiError::closed())?,
        )
    }

    /// Signs the agent out (`auth/logout`); an agent that cannot answers
    /// that the method is not found.
    pub async fn logout(&self) -> Result<(), UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::Logout { reply })
            .map_err(|_| UiError::closed())?;
        logged("auth/logout", replied.await.map_err(|_| UiError::closed())?)
    }

    /// The webview's answer to the agent's question `id`; false when none waits under it.
    pub fn answer(&self, id: u64, answer: Value) -> bool {
        self.shared
            .asks
            .lock()
            .expect("the asks")
            .answer(id, answer)
    }
}

/// What the Chat can show, which the agent is told when the session starts.
fn initialize() -> InitializeRequest {
    serde_json::from_value(json!({
        "protocolVersion": 1,
        "clientCapabilities": {
            "subagents": {},
            "session": { "compaction": {}, "promptSuggestions": {} },
            "elicitation": { "form": {} },
            "auth": { "terminal": true },
        },
        "clientInfo": {
            "name": "adroit-chat",
            "title": "adroit-chat",
            "version": env!("CARGO_PKG_VERSION"),
        },
    }))
    .expect("an initialize request")
}

async fn run<A>(
    agent: A,
    cwd: PathBuf,
    extensions: bool,
    fork: Option<String>,
    shared: Arc<Shared>,
    commanded: &mut mpsc::UnboundedReceiver<Command>,
    opened: &watch::Sender<Option<Result<SessionInfo, UiError>>>,
) -> Result<(), acp_adapter::acp::Error>
where
    A: ConnectTo<Client> + 'static,
{
    let updates = shared.clone();
    let statuses = shared.clone();
    let queue = shared.clone();
    let activities = shared.clone();
    let permissions = shared.clone();
    let elicitations = shared.clone();
    Client
        .v1()
        .on_receive_notification(
            async move |status: AuthStatusUpdateNotification, _cx| {
                statuses.emit(ToUi::AuthStatus {
                    status: ToUi::json(&status),
                });
                Ok(())
            },
            acp_adapter::acp::on_receive_notification!(),
        )
        .on_receive_notification(
            async move |notification: SessionNotification, _cx| {
                updates.emit(ToUi::SessionUpdate {
                    notification: ToUi::json(&notification),
                });
                Ok(())
            },
            acp_adapter::acp::on_receive_notification!(),
        )
        .on_receive_notification(
            async move |told: ActivityNotification, _cx| {
                activities.emit(ToUi::ActivityChanged {
                    session_id: told.session_id,
                    activity: told.activity,
                });
                Ok(())
            },
            acp_adapter::acp::on_receive_notification!(),
        )
        .on_receive_notification(
            async move |changed: QueueChangedNotification, _cx| {
                queue.emit(ToUi::QueueChanged {
                    session_id: changed.session_id.0.to_string(),
                    prompts: ToUi::json(&changed.prompts),
                });
                Ok(())
            },
            acp_adapter::acp::on_receive_notification!(),
        )
        // The Chat shows no usage limits; left unhandled, the SDK would park
        // each one for a session handler that never comes.
        .on_receive_notification(
            async |_: UsageLimitsChangedNotification, _cx| Ok(()),
            acp_adapter::acp::on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: RequestPermissionRequest, responder, cx| {
                let (id, answered) = permissions.ask();
                let withdrawn = responder.cancellation();
                let asks = permissions.clone();
                permissions.emit(ToUi::RequestPermission {
                    id,
                    request: ToUi::json(&request),
                });
                // Answered apart from the dispatch loop, so the session's
                // updates keep flowing while the question waits.
                cx.spawn(async move {
                    let answer = asks.answer_of(id, answered, withdrawn).await;
                    responder.respond(bridge::permission_response(answer))
                })
            },
            acp_adapter::acp::on_receive_request!(),
        )
        .on_receive_request(
            async move |request: CreateElicitationRequest, responder, cx| {
                let (id, answered) = elicitations.ask();
                let withdrawn = responder.cancellation();
                let asks = elicitations.clone();
                elicitations.emit(ToUi::CreateElicitation {
                    id,
                    request: ToUi::json(&request),
                });
                cx.spawn(async move {
                    let answer = asks.answer_of(id, answered, withdrawn).await;
                    responder.respond(bridge::elicitation_response(answer))
                })
            },
            acp_adapter::acp::on_receive_request!(),
        )
        .connect_with(agent, async move |cx| {
            let init = cx.send_request(initialize()).block_task().await?;
            let images =
                ToUi::json(&init.agent_capabilities)["promptCapabilities"]["image"] == true;
            let methods = ToUi::json(&init.auth_methods);
            let delivery = ToUi::json(&init.meta)["acpAdapter"]["delivery"].clone();
            let context = !ToUi::json(&init.meta)["acpAdapter"]["context"].is_null();
            let info = |id: Option<&SessionId>, given: &Value| SessionInfo {
                session_id: id.map(|id| id.0.to_string()).unwrap_or_default(),
                cwd: cwd.clone(),
                agent: ToUi::json(&init.agent_info),
                extensions,
                sign_in_required: id.is_none(),
                auth_methods: methods.clone(),
                protocol: 1,
                acp: Value::Null,
                images,
                can_set_title: false,
                config_options: given["configOptions"].clone(),
                modes: given["modes"].clone(),
                delivery: delivery.clone(),
                context,
                context_breakdown: false,
                mcp: false,
            };
            // The session opens once the agent has a signed-in user; until
            // then the Chat asks for a sign-in.
            let mut session: Option<SessionId> = None;
            let mut given = Value::Null;
            let forks = init.agent_capabilities.session_capabilities.fork.is_some();
            let open = async || -> Result<(SessionId, Value), acp_adapter::acp::Error> {
                match &fork {
                    None => {
                        let new = NewSessionRequest::new(cwd.clone());
                        let opened = cx.send_request(new).block_task().await?;
                        Ok((opened.session_id.clone(), ToUi::json(&opened)))
                    }
                    Some(_) if !forks => Err(crate::chat::cannot_fork()),
                    Some(id) => {
                        let fork = ForkSessionRequest::new(SessionId::new(id.clone()), cwd.clone());
                        let opened = cx.send_request(fork).block_task().await?;
                        Ok((opened.session_id.clone(), ToUi::json(&opened)))
                    }
                }
            };
            match open().await {
                Ok((id, opened)) => {
                    given = opened;
                    session = Some(id);
                }
                Err(error) if bridge::is_auth_required(&error) => {}
                Err(error) => return Err(error),
            }
            let _ = opened.send(Some(Ok(info(session.as_ref(), &given))));
            while let Some(command) = commanded.recv().await {
                match command {
                    Command::Authenticate {
                        method_id,
                        meta,
                        reply,
                    } => {
                        if bridge::is_agent_method(&methods, &method_id) {
                            let request = serde_json::from_value::<AuthenticateRequest>(
                                bridge::sign_in_params(&method_id, meta),
                            )
                            .map_err(|e| UiError::invalid(e.to_string()));
                            let signed = match request {
                                Ok(request) => cx
                                    .send_request(request)
                                    .block_task()
                                    .await
                                    .map(|_| ())
                                    .map_err(|e| UiError::from_acp(&e)),
                                Err(error) => Err(error),
                            };
                            if let Err(error) = signed {
                                let _ = reply.send(Err(error));
                                continue;
                            }
                        }
                        if session.is_none() {
                            match open().await {
                                Ok((id, opened)) => {
                                    given = opened;
                                    session = Some(id);
                                }
                                Err(error) => {
                                    let _ = reply.send(Err(UiError::from_acp(&error)));
                                    continue;
                                }
                            }
                            let _ = opened.send(Some(Ok(info(session.as_ref(), &given))));
                        }
                        let _ = reply.send(Ok(info(session.as_ref(), &given)));
                    }
                    Command::Prompt {
                        prompt,
                        meta,
                        reply,
                        ..
                    } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Err(UiError::auth_required()));
                            continue;
                        };
                        match bridge::prompt_request(id, prompt, meta) {
                            Ok(request) => {
                                let sent = cx.send_request(request);
                                tokio::spawn(async move {
                                    let response = sent.block_task().await;
                                    let _ = reply.send(
                                        response
                                            .map(|r| ToUi::json(&r))
                                            .map_err(|e| UiError::from_acp(&e)),
                                    );
                                });
                            }
                            Err(error) => {
                                let _ = reply.send(Err(error));
                            }
                        }
                    }
                    Command::Cancel => {
                        if let Some(id) = &session {
                            cx.send_notification(CancelNotification::new(id.clone()))?;
                        }
                    }
                    Command::Close { reply } => {
                        let _ = reply.send(Ok(()));
                        break;
                    }
                    Command::Logout { reply } => {
                        let _ = reply.send(Err(UiError::not_found("logout")));
                    }
                    Command::SetTitle { reply, .. } => {
                        let _ = reply.send(Err(UiError::not_found("session/set_title")));
                    }
                    Command::ReadContext { reply } => {
                        let _ = reply.send(Err(UiError::not_found(READ_CONTEXT)));
                    }
                    Command::Mcp { method, reply, .. } => {
                        let _ = reply.send(Err(UiError::not_found(method)));
                    }
                    Command::SetConfigOption {
                        config_id,
                        value,
                        reply,
                    } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Err(UiError::auth_required()));
                            continue;
                        };
                        let change = bridge::config_change(&id.0, &config_id, value, false);
                        match serde_json::from_value::<SetSessionConfigOptionRequest>(change) {
                            Ok(request) => {
                                let sent = cx.send_request(request);
                                tokio::spawn(async move {
                                    let response = sent.block_task().await;
                                    let _ = reply.send(
                                        response
                                            .map(|r| ToUi::json(&r))
                                            .map_err(|e| UiError::from_acp(&e)),
                                    );
                                });
                            }
                            Err(error) => {
                                let _ = reply.send(Err(UiError::invalid(error.to_string())));
                            }
                        }
                    }
                    Command::QueueRemove { prompt_id, reply } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Ok(false));
                            continue;
                        };
                        let sent = cx.send_request(QueueRemoveRequest {
                            session_id: id.clone(),
                            prompt_id,
                        });
                        tokio::spawn(async move {
                            let removed = sent.block_task().await;
                            let _ = reply.send(
                                removed
                                    .map(|r| r.removed)
                                    .map_err(|e| UiError::from_acp(&e)),
                            );
                        });
                    }
                    Command::QueueDeliver {
                        prompt_id,
                        delivery,
                        reply,
                    } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Ok(Redelivery::Absent));
                            continue;
                        };
                        let sent = cx.send_request(QueueDeliverRequest {
                            session_id: id.clone(),
                            prompt_id,
                            delivery,
                        });
                        tokio::spawn(async move {
                            let delivered = sent.block_task().await;
                            let _ = reply.send(
                                delivered
                                    .map(|r| r.status)
                                    .map_err(|e| UiError::from_acp(&e)),
                            );
                        });
                    }
                }
            }
            Ok(())
        })
        .await
}

/// `result`, its error logged as the answer to `request`.
fn logged<T>(request: &str, result: Result<T, UiError>) -> Result<T, UiError> {
    result.inspect_err(|error| error.log(request))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    fn closed(n: usize) -> ToUi {
        ToUi::Closed {
            error: Some(n.to_string()),
        }
    }

    #[test]
    fn the_agent_is_told_the_chat_takes_compactions() {
        let session = initialize().client_capabilities.session;

        assert!(session.and_then(|session| session.compaction).is_some());
    }

    #[test]
    fn what_was_held_reaches_the_page_before_what_comes_while_it_is_given() {
        let shared = Arc::new(Shared {
            outbox: Mutex::new(Outbox::default()),
            asks: Mutex::new(Asks::default()),
        });
        shared.emit(closed(1));
        shared.emit(closed(2));
        let seen = Arc::new(Mutex::new(Vec::new()));
        let (giving, given) = mpsc::channel();
        let (go, wait) = mpsc::channel::<()>();
        let wait = Mutex::new(wait);
        let sink: Sink = {
            let seen = seen.clone();
            Arc::new(move |message| {
                let first = message == closed(1);
                seen.lock().unwrap().push(message);
                if first {
                    // Hold the first held message until a new one is on its way.
                    giving.send(()).unwrap();
                    wait.lock().unwrap().recv().unwrap();
                }
            })
        };
        let attaching = {
            let shared = shared.clone();
            std::thread::spawn(move || shared.attach(sink))
        };
        given.recv().unwrap();
        let emitting = {
            let shared = shared.clone();
            std::thread::spawn(move || shared.emit(closed(3)))
        };
        // Long enough for the new message to overtake the held ones if it could.
        let _ = mpsc::channel::<()>()
            .1
            .recv_timeout(Duration::from_millis(100));
        go.send(()).unwrap();
        attaching.join().unwrap();
        emitting.join().unwrap();
        assert_eq!(*seen.lock().unwrap(), vec![closed(1), closed(2), closed(3)]);
    }
}
