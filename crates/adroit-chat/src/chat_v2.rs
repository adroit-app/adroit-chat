//! The Chat's ACP client speaking v2, as acp-adapter serves it: a prompt is
//! answered when the agent takes it in, and the session tells its own state.
//! An agent that answers `initialize` with a lower version is left to the v1
//! client.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use acp_adapter::acp::{Client, ConnectTo};
use acp_adapter::adapter::Redelivery;
use acp_adapter::adapter::ext::{
    QueueChangedNotification, QueueDeliverRequest, QueueRemoveRequest,
};
use agent_client_protocol::UntypedMessage;
use agent_client_protocol::v2::InitializeOutcome;
use agent_client_protocol::v2::schema as v2;
use serde_json::{Value, json};
use tokio::sync::{Notify, mpsc, watch};

use crate::bridge::{self, ToUi, UiError};
use crate::chat::{
    ActivityNotification, Command, Defaults, Opening, READ_CONTEXT, SessionInfo, Shared,
};

/// How a v2 connection ended.
pub(crate) enum Ran {
    /// It served the session until the webview went away.
    Served,
    /// The agent speaks only a lower version; nothing was opened.
    Lower,
}

/// What the Chat can show, which the agent is told when the session starts.
pub(crate) fn initialize() -> v2::InitializeRequest {
    serde_json::from_value(json!({
        "protocolVersion": 2,
        "info": {
            "name": "adroit-chat",
            "title": "adroit-chat",
            "version": env!("CARGO_PKG_VERSION"),
        },
        "capabilities": {
            "elicitation": { "form": {} },
            "auth": { "terminal": {} },
            "session": { "promptSuggestions": {} },
        },
    }))
    .expect("a v2 initialize request")
}

fn request<T: serde::de::DeserializeOwned>(value: Value) -> Result<T, UiError> {
    serde_json::from_value(value).map_err(|e| UiError::invalid(e.to_string()))
}

pub(crate) async fn run<A>(
    agent: A,
    cwd: PathBuf,
    opening: Opening,
    defaults: &Defaults,
    shared: Arc<Shared>,
    commanded: &mut mpsc::UnboundedReceiver<Command>,
    opened: &watch::Sender<Option<Result<SessionInfo, UiError>>>,
) -> Result<Ran, acp_adapter::acp::Error>
where
    A: ConnectTo<Client> + 'static,
{
    let updates = shared.clone();
    let queue = shared.clone();
    let activities = shared.clone();
    let statuses = shared.clone();
    let permissions = shared.clone();
    let elicitations = shared.clone();
    // Told when a resumed session's history has all been replayed.
    let replayed = Arc::new(Notify::new());
    let replaying = replayed.clone();
    // A resumed session's history replays its old turns, failures and all;
    // those were logged when they happened.
    let in_replay = Arc::new(AtomicBool::new(false));
    let replay_seen = in_replay.clone();
    Client
        .v2()
        .on_receive_notification(
            async move |notification: v2::UpdateSessionNotification, _cx| {
                if matches!(notification.update, v2::SessionUpdate::ReplayComplete(_)) {
                    replay_seen.store(false, Ordering::SeqCst);
                    replaying.notify_one();
                }
                let notification = ToUi::json(&notification);
                if !replay_seen.load(Ordering::SeqCst)
                    && let Some(error) = bridge::turn_error(&notification)
                {
                    error.log("session/prompt");
                }
                updates.emit(ToUi::SessionUpdate { notification });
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
        .on_receive_notification(
            async move |status: v2::AuthStatusUpdateNotification, _cx| {
                statuses.emit(ToUi::AuthStatus {
                    status: ToUi::json(&status),
                });
                Ok(())
            },
            acp_adapter::acp::on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: v2::RequestPermissionRequest, responder, cx| {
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
                    responder.respond(bridge::answer_or(
                        answer,
                        json!({ "outcome": { "outcome": "cancelled" } }),
                    ))
                })
            },
            acp_adapter::acp::on_receive_request!(),
        )
        .on_receive_request(
            async move |request: v2::CreateElicitationRequest, responder, cx| {
                let (id, answered) = elicitations.ask();
                let withdrawn = responder.cancellation();
                let asks = elicitations.clone();
                elicitations.emit(ToUi::CreateElicitation {
                    id,
                    request: ToUi::json(&request),
                });
                cx.spawn(async move {
                    let answer = asks.answer_of(id, answered, withdrawn).await;
                    responder.respond(bridge::answer_or(answer, json!({ "action": "cancel" })))
                })
            },
            acp_adapter::acp::on_receive_request!(),
        )
        .connect_with(agent, async move |cx| {
            let init = match cx.send_initialize(initialize()).block_task().await? {
                InitializeOutcome::Initialized(init) => init,
                _ => return Ok(Ran::Lower),
            };
            let methods = bridge::methods_from_v2(&ToUi::json(&init.auth_methods));
            let images = !ToUi::json(&init.capabilities)["session"]["prompt"]["image"].is_null();
            let can_set_title = !ToUi::json(&init.capabilities)["session"]["title"].is_null();
            let forks = !ToUi::json(&init.capabilities)["session"]["fork"].is_null();
            let ours = adapter_meta(&ToUi::json(&init.meta));
            let extensions = ours.is_some();
            let delivery = ours
                .as_ref()
                .and_then(|ours| ours.get("delivery").cloned())
                .unwrap_or(Value::Null);
            let context = ours
                .as_ref()
                .is_some_and(|ours| !ours.get("context").unwrap_or(&Value::Null).is_null());
            let context_breakdown = ours
                .as_ref()
                .is_some_and(|ours| !ours["contextBreakdown"].is_null());
            let mcp = ours.as_ref().is_some_and(|ours| !ours["mcp"].is_null());
            let revision = ours
                .and_then(|ours| ours.get("acp").cloned())
                .unwrap_or(Value::Null);
            if !revision.is_null() {
                tracing::info!(%revision, "the agent speaks ACP v2");
            }
            let info = |id: Option<&v2::SessionId>, given: &Value| SessionInfo {
                session_id: id.map(|id| id.0.to_string()).unwrap_or_default(),
                cwd: cwd.clone(),
                agent: ToUi::json(&init.info),
                extensions,
                sign_in_required: id.is_none(),
                auth_methods: methods.clone(),
                protocol: 2,
                acp: revision.clone(),
                images,
                can_set_title,
                config_options: given["configOptions"].clone(),
                modes: Value::Null,
                delivery: delivery.clone(),
                context,
                context_breakdown,
                mcp,
            };
            let invalid = |e: UiError| acp_adapter::acp::Error::invalid_params().data(e.message);
            let open =
                async || -> Result<Option<(v2::SessionId, Value)>, acp_adapter::acp::Error> {
                    let opening = match &opening {
                        Opening::New => {
                            let new = request::<v2::NewSessionRequest>(json!({ "cwd": cwd }))
                                .map_err(invalid)?;
                            cx.send_request(new).block_task().await.map(|opened| {
                                let given = ToUi::json(&opened);
                                (opened.session_id, given)
                            })
                        }
                        Opening::Resume(id) => {
                            let resume = request::<v2::ResumeSessionRequest>(json!({
                                "sessionId": id,
                                "cwd": cwd,
                                "replayFrom": { "type": "start" },
                            }))
                            .map_err(invalid)?;
                            in_replay.store(true, Ordering::SeqCst);
                            let resumed = cx.send_request(resume).block_task().await;
                            if resumed.is_ok() {
                                // Prompts wait until the history is all in the transcript.
                                replayed.notified().await;
                            } else {
                                in_replay.store(false, Ordering::SeqCst);
                            }
                            resumed.map(|resumed| {
                                (v2::SessionId::new(id.clone()), ToUi::json(&resumed))
                            })
                        }
                        Opening::Fork(_) if !forks => Err(crate::chat::cannot_fork()),
                        Opening::Fork(id) => {
                            let fork = request::<v2::ForkSessionRequest>(json!({
                                "sessionId": id,
                                "cwd": cwd,
                            }))
                            .map_err(invalid)?;
                            in_replay.store(true, Ordering::SeqCst);
                            // The copy's history follows the answer that names it.
                            let forked = cx.send_request(fork).block_task().await;
                            if forked.is_ok() {
                                replayed.notified().await;
                            } else {
                                in_replay.store(false, Ordering::SeqCst);
                            }
                            forked.map(|forked| {
                                let given = ToUi::json(&forked);
                                (forked.session_id, given)
                            })
                        }
                    };
                    match opening {
                        Ok((id, mut given)) => {
                            let mut tried = HashSet::new();
                            // What a change offers may differ from before it, as
                            // the efforts each model takes do.
                            while let Some((config_id, value)) =
                                bridge::default_changes(&given["configOptions"], defaults)
                                    .into_iter()
                                    .find(|(id, _)| !tried.contains(id))
                            {
                                tried.insert(config_id.clone());
                                let change = request::<v2::SetSessionConfigOptionRequest>(
                                    bridge::config_change(&id.0, &config_id, value, true),
                                )
                                .map_err(invalid)?;
                                match cx.send_request(change).block_task().await {
                                    Ok(changed) => {
                                        given["configOptions"] =
                                            ToUi::json(&changed)["configOptions"].clone();
                                    }
                                    Err(error) => {
                                        let error = UiError::from_acp(&error);
                                        tracing::debug!(
                                            %config_id,
                                            message = %error.message,
                                            "the agent did not take a default"
                                        );
                                    }
                                }
                            }
                            Ok(Some((id, given)))
                        }
                        Err(error) if bridge::is_auth_required(&error) => Ok(None),
                        Err(error) => Err(error),
                    }
                };
            let close = async |id: &v2::SessionId| -> Result<(), UiError> {
                let close = request::<v2::CloseSessionRequest>(json!({ "sessionId": id.0 }))?;
                cx.send_request(close)
                    .block_task()
                    .await
                    .map(|_| ())
                    .map_err(|e| UiError::from_acp(&e))
            };
            let (mut session, mut given) = match open().await? {
                Some((id, given)) => (Some(id), given),
                None => (None, Value::Null),
            };
            let _ = opened.send(Some(Ok(info(session.as_ref(), &given))));
            while let Some(command) = commanded.recv().await {
                match command {
                    Command::Close { reply } => {
                        let closed = match session.take() {
                            Some(id) => close(&id).await,
                            None => Ok(()),
                        };
                        let _ = reply.send(closed);
                        return Ok(Ran::Served);
                    }
                    Command::SetTitle { title, reply } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Err(UiError::auth_required()));
                            continue;
                        };
                        let sent = request::<v2::SetSessionTitleRequest>(
                            json!({ "sessionId": id.0, "title": title }),
                        )
                        .map(|rename| cx.send_request(rename));
                        tokio::spawn(async move {
                            let renamed = match sent {
                                Ok(sent) => sent
                                    .block_task()
                                    .await
                                    .map(|_| ())
                                    .map_err(|e| UiError::from_acp(&e)),
                                Err(error) => Err(error),
                            };
                            let _ = reply.send(renamed);
                        });
                    }
                    Command::ReadContext { reply } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Err(UiError::auth_required()));
                            continue;
                        };
                        let sent = UntypedMessage::new(READ_CONTEXT, json!({ "sessionId": id.0 }))
                            .map(|read| cx.send_request(read));
                        tokio::spawn(async move {
                            let told = match sent {
                                Ok(sent) => sent.block_task().await,
                                Err(error) => Err(error),
                            };
                            let _ = reply.send(told.map_err(|e| UiError::from_acp(&e)));
                        });
                    }
                    Command::Mcp {
                        method,
                        mut params,
                        reply,
                    } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Err(UiError::auth_required()));
                            continue;
                        };
                        params["sessionId"] = json!(id.0);
                        let sent =
                            UntypedMessage::new(method, params).map(|ask| cx.send_request(ask));
                        tokio::spawn(async move {
                            let told = match sent {
                                Ok(sent) => sent.block_task().await,
                                Err(error) => Err(error),
                            };
                            let _ = reply.send(told.map_err(|e| UiError::from_acp(&e)));
                        });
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
                        let sent = request::<v2::SetSessionConfigOptionRequest>(
                            bridge::config_change(&id.0, &config_id, value, true),
                        )
                        .map(|change| cx.send_request(change));
                        tokio::spawn(async move {
                            let changed = match sent {
                                Ok(sent) => sent
                                    .block_task()
                                    .await
                                    .map(|r| ToUi::json(&r))
                                    .map_err(|e| UiError::from_acp(&e)),
                                Err(error) => Err(error),
                            };
                            let _ = reply.send(changed);
                        });
                    }
                    Command::Logout { reply } => {
                        let sent = request::<v2::LogoutAuthRequest>(json!({}))
                            .map(|logout| cx.send_request(logout));
                        tokio::spawn(async move {
                            let signed_out = match sent {
                                Ok(sent) => sent
                                    .block_task()
                                    .await
                                    .map(|_| ())
                                    .map_err(|e| UiError::from_acp(&e)),
                                Err(error) => Err(error),
                            };
                            let _ = reply.send(signed_out);
                        });
                    }
                    Command::Authenticate {
                        method_id,
                        meta,
                        reply,
                    } => {
                        // A method the user ran elsewhere, as in a terminal, is
                        // not the agent's to handle: the session is only opened again.
                        if bridge::is_agent_method(&methods, &method_id) {
                            let signed = match request::<v2::LoginAuthRequest>(
                                bridge::sign_in_params(&method_id, meta),
                            ) {
                                Ok(login) => cx
                                    .send_request(login)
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
                                Ok(Some((id, reopened))) => {
                                    session = Some(id);
                                    given = reopened;
                                    let _ = opened.send(Some(Ok(info(session.as_ref(), &given))));
                                }
                                Ok(None) => {
                                    let _ = reply.send(Err(UiError::auth_required()));
                                    continue;
                                }
                                Err(error) => {
                                    let _ = reply.send(Err(UiError::from_acp(&error)));
                                    continue;
                                }
                            }
                        }
                        let _ = reply.send(Ok(info(session.as_ref(), &given)));
                    }
                    Command::Prompt {
                        prompt,
                        meta,
                        idempotency_key,
                        reply,
                    } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Err(UiError::auth_required()));
                            continue;
                        };
                        let mut body = json!({ "sessionId": id.0, "prompt": prompt });
                        if let Some(key) = idempotency_key {
                            body["idempotencyKey"] = json!(key);
                        }
                        if let Some(meta) = meta.filter(|m| m.is_object()) {
                            body["_meta"] = meta;
                        }
                        match request::<v2::PromptRequest>(body) {
                            Ok(prompt) => {
                                let sent = cx.send_request(prompt);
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
                            let cancel = request::<v2::CancelSessionNotification>(
                                json!({ "sessionId": id.0 }),
                            )
                            .map_err(|e| {
                                acp_adapter::acp::Error::invalid_params().data(e.message)
                            })?;
                            cx.send_notification(cancel)?;
                        }
                    }
                    Command::QueueRemove { prompt_id, reply } => {
                        let Some(id) = &session else {
                            let _ = reply.send(Ok(false));
                            continue;
                        };
                        let sent = cx.send_request(QueueRemoveRequest {
                            session_id: acp_adapter::acp::v1::schema::SessionId::new(
                                id.0.to_string(),
                            ),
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
                            session_id: acp_adapter::acp::v1::schema::SessionId::new(
                                id.0.to_string(),
                            ),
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
            // Every Chat is gone: the session ends with them.
            if let Some(id) = session
                && let Err(error) = close(&id).await
            {
                tracing::debug!(error = %error.message, "could not close the session");
            }
            Ok(Ran::Served)
        })
        .await
}

/// What acp-adapter says of itself in `initialize`'s `_meta`: there only when
/// the agent side is acp-adapter's own, not an agent it passes through, so
/// only then are its queue extensions and per-prompt delivery there.
fn adapter_meta(meta: &Value) -> Option<Value> {
    meta.get("acpAdapter").cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_acp_adapter_s_own_agent_side_has_its_extensions() {
        let ours = json!({ "acpAdapter": { "acp": { "protocols": [1, 2] } } });
        assert_eq!(
            adapter_meta(&ours).and_then(|m| m.get("acp").cloned()),
            Some(json!({ "protocols": [1, 2] }))
        );
        assert_eq!(adapter_meta(&Value::Null), None);
        assert_eq!(adapter_meta(&json!({ "vendor": {} })), None);
    }
}
