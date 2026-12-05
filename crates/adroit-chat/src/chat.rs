//! The ACP client the Chat reaches an agent through: it runs the agent
//! in-process, opens one session, and relays between it and the webview.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use acp_adapter::acp::v1::schema::{
    CancelNotification, CreateElicitationRequest, InitializeRequest, NewSessionRequest,
    RequestPermissionRequest, SessionId, SessionNotification,
};
use acp_adapter::acp::{Client, ConnectTo};
use acp_adapter::adapter::ext::{QueueChangedNotification, QueueRemoveRequest};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot, watch};

use crate::bridge::{self, Asks, ToUi, UiError};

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
}

/// Where messages for the webview go once it is attached.
pub type Sink = Arc<dyn Fn(ToUi) + Send + Sync>;

enum Command {
    Prompt {
        prompt: Value,
        meta: Option<Value>,
        reply: oneshot::Sender<Result<Value, UiError>>,
    },
    Cancel,
    QueueRemove {
        prompt_id: String,
        reply: oneshot::Sender<Result<bool, UiError>>,
    },
}

/// Messages for the webview, held until it attaches.
#[derive(Default)]
struct Outbox {
    sink: Option<Sink>,
    held: Vec<ToUi>,
}

struct Shared {
    outbox: Mutex<Outbox>,
    asks: Mutex<Asks>,
}

impl Shared {
    fn emit(&self, message: ToUi) {
        let Ok(mut outbox) = self.outbox.lock() else {
            return;
        };
        match outbox.sink.clone() {
            Some(sink) => {
                drop(outbox);
                sink(message);
            }
            None => outbox.held.push(message),
        }
    }

    fn ask(&self) -> (u64, oneshot::Receiver<Option<Value>>) {
        self.asks.lock().expect("the asks").ask()
    }
}

/// One agent's session, run in-process, as the webview reaches it. Cheap to
/// clone; the agent stops when the last clone is dropped.
#[derive(Clone)]
pub struct Chat {
    commands: mpsc::UnboundedSender<Command>,
    shared: Arc<Shared>,
    info: watch::Receiver<Option<Result<SessionInfo, UiError>>>,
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
                let result = runtime.block_on(run(
                    agent,
                    cwd,
                    extensions,
                    running.clone(),
                    commanded,
                    &opened,
                ));
                if let Err(error) = &result
                    && opened.borrow().is_none()
                {
                    let _ = opened.send(Some(Err(UiError::from_acp(error))));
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
        })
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
        let held = {
            let mut outbox = self.shared.outbox.lock().expect("the outbox");
            outbox.sink = Some(sink.clone());
            std::mem::take(&mut outbox.held)
        };
        for message in held {
            sink(message);
        }
    }

    /// `session/prompt`: resolves with the response when its turn ends.
    pub async fn prompt(&self, prompt: Value, meta: Option<Value>) -> Result<Value, UiError> {
        let (reply, replied) = oneshot::channel();
        self.commands
            .send(Command::Prompt {
                prompt,
                meta,
                reply,
            })
            .map_err(|_| UiError::closed())?;
        replied.await.map_err(|_| UiError::closed())?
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
        replied.await.map_err(|_| UiError::closed())?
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
        "clientCapabilities": { "subagents": {}, "elicitation": { "form": {} } },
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
    shared: Arc<Shared>,
    mut commanded: mpsc::UnboundedReceiver<Command>,
    opened: &watch::Sender<Option<Result<SessionInfo, UiError>>>,
) -> Result<(), acp_adapter::acp::Error>
where
    A: ConnectTo<Client> + 'static,
{
    let updates = shared.clone();
    let queue = shared.clone();
    let permissions = shared.clone();
    let elicitations = shared.clone();
    Client
        .v1()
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
            async move |changed: QueueChangedNotification, _cx| {
                queue.emit(ToUi::QueueChanged {
                    session_id: changed.session_id.0.to_string(),
                    prompts: ToUi::json(&changed.prompts),
                });
                Ok(())
            },
            acp_adapter::acp::on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: RequestPermissionRequest, responder, cx| {
                let (id, answered) = permissions.ask();
                permissions.emit(ToUi::RequestPermission {
                    id,
                    request: ToUi::json(&request),
                });
                // Answered apart from the dispatch loop, so the session's
                // updates keep flowing while the question waits.
                cx.spawn(async move {
                    let answer = answered.await.ok().flatten();
                    responder.respond(bridge::permission_response(answer))
                })
            },
            acp_adapter::acp::on_receive_request!(),
        )
        .on_receive_request(
            async move |request: CreateElicitationRequest, responder, cx| {
                let (id, answered) = elicitations.ask();
                elicitations.emit(ToUi::CreateElicitation {
                    id,
                    request: ToUi::json(&request),
                });
                cx.spawn(async move {
                    let answer = answered.await.ok().flatten();
                    responder.respond(bridge::elicitation_response(answer))
                })
            },
            acp_adapter::acp::on_receive_request!(),
        )
        .connect_with(agent, async move |cx| {
            let init = cx.send_request(initialize()).block_task().await?;
            let session = cx
                .send_request(NewSessionRequest::new(cwd.clone()))
                .block_task()
                .await?;
            let id: SessionId = session.session_id;
            let _ = opened.send(Some(Ok(SessionInfo {
                session_id: id.0.to_string(),
                cwd,
                agent: ToUi::json(&init.agent_info),
                extensions,
            })));
            while let Some(command) = commanded.recv().await {
                match command {
                    Command::Prompt {
                        prompt,
                        meta,
                        reply,
                    } => match bridge::prompt_request(&id, prompt, meta) {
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
                    },
                    Command::Cancel => {
                        cx.send_notification(CancelNotification::new(id.clone()))?;
                    }
                    Command::QueueRemove { prompt_id, reply } => {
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
                }
            }
            Ok(())
        })
        .await
}
