//! The Chat's ACP client as the webview sees it, with a scripted agent
//! behind acp-adapter, in-process: no window, no port, no program started.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use acp_adapter::acp::schema::ProtocolVersion;
use acp_adapter::acp::v1::schema as v1;
use acp_adapter::acp::v1::schema::{
    ContentBlock, ContentChunk, MessageId, PermissionOption, PermissionOptionKind, SessionUpdate,
    StopReason, ToolCallUpdate, ToolCallUpdateFields,
};
use acp_adapter::acp::v2::schema as v2;
use acp_adapter::acp::{Agent, BoxFuture, Client, ConnectTo, on_receive_request};
use acp_adapter::adapter::{
    Adapter, AgentCommand, AgentEvent, AgentInfo, AgentLink, Answer, AskId, Backend, Delivering,
    Delivery, Open, Opened, Question, Redelivery,
};
use acp_adapter::mcp::{McpAnswer, McpAsk};
use adroit_chat::Chat;
use adroit_chat::bridge::ToUi;
use serde_json::{Value, json};
use tokio::sync::{Notify, mpsc};

const TIMEOUT: Duration = Duration::from_secs(10);

/// An agent that echoes each prompt, asks permission when told "ask",
/// holds its turn when told "hold" until the next prompt is withdrawn,
/// suggests the user's next prompt after its turn when told "suggest",
/// says each item of a prompt's context before it echoes the prompt,
/// fails its turn when told "fail", and counts the tokens its turn spent
/// when told "usage". It is handed prompts during a turn, next
/// or now, though it takes none in, and gives each back when asked.
struct Scripted;

impl Backend for Scripted {
    fn info(&self) -> AgentInfo {
        AgentInfo {
            name: "scripted".into(),
            title: Some("Scripted".into()),
            version: "0".into(),
            load_session: false,
            image: false,
            embedded_context: false,
            auth_methods: Vec::new(),
            logout: false,
            list_sessions: false,
            set_title: false,
            fork_session: false,
            mcp_servers: false,
        }
    }

    fn delivering(&self) -> Delivering {
        Delivering {
            now: Delivery::Now,
            next: Delivery::Next,
            recall: true,
        }
    }

    fn takes_context(&self) -> bool {
        true
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        let (commands, mut commanded) = mpsc::unbounded_channel::<AgentCommand>();
        let (events, received) = mpsc::unbounded_channel();
        let session = open.session_id.clone();
        tokio::spawn(async move {
            let say = |text: String| AgentEvent::Update {
                session: session.clone(),
                update: SessionUpdate::AgentMessageChunk(
                    // v2 tells each message by its id.
                    ContentChunk::new(text.clone().into())
                        .message_id(MessageId::new(format!("m-{text}"))),
                ),
            };
            while let Some(command) = commanded.recv().await {
                match command {
                    AgentCommand::Prompt {
                        id,
                        prompt,
                        context,
                    } => {
                        let _ = events.send(AgentEvent::Taken { id });
                        for item in context {
                            let _ = events.send(say(format!("context: {item}")));
                        }
                        let text = match &prompt[0] {
                            ContentBlock::Text(text) => text.text.clone(),
                            _ => String::new(),
                        };
                        let _ = events.send(say(format!("echo: {text}")));
                        match text.as_str() {
                            "ask" => {
                                let _ = events.send(AgentEvent::Asked {
                                    ask: AskId("a1".into()),
                                    question: Question::Permission {
                                        session: session.clone(),
                                        tool_call: ToolCallUpdate::new(
                                            "t1",
                                            ToolCallUpdateFields::new().title("Run ls".to_string()),
                                        ),
                                        options: vec![
                                            PermissionOption::new(
                                                "allow",
                                                "Allow",
                                                PermissionOptionKind::AllowOnce,
                                            ),
                                            PermissionOption::new(
                                                "reject",
                                                "Reject",
                                                PermissionOptionKind::RejectOnce,
                                            ),
                                        ],
                                        rule: None,
                                    },
                                });
                            }
                            "fail" => {
                                let _ = events.send(AgentEvent::TurnFailed {
                                    error: "the model is overloaded".into(),
                                });
                            }
                            "usage" => {
                                let _ = events.send(AgentEvent::TurnUsage {
                                    usage: serde_json::from_value(json!({
                                        "totalTokens": 1_350,
                                        "inputTokens": 1_200,
                                        "outputTokens": 150,
                                        "thoughtTokens": 40,
                                        "cachedReadTokens": 900,
                                        "cachedWriteTokens": 300,
                                    }))
                                    .unwrap(),
                                });
                                let _ = events.send(AgentEvent::TurnEnded {
                                    stop: StopReason::EndTurn,
                                });
                            }
                            "suggest" => {
                                let _ = events.send(AgentEvent::TurnEnded {
                                    stop: StopReason::EndTurn,
                                });
                                let _ = events.send(AgentEvent::Suggested {
                                    prompt: vec![ContentBlock::from("run the tests")],
                                });
                            }
                            // Ends when the Chat cancels it.
                            "hold" => {}
                            _ => {
                                let _ = events.send(AgentEvent::TurnEnded {
                                    stop: StopReason::EndTurn,
                                });
                            }
                        }
                    }
                    AgentCommand::Answer { answer, .. } => {
                        let said = match answer {
                            Answer::Selected { option } => option,
                            _ => "cancelled".into(),
                        };
                        let _ = events.send(say(format!("answered: {said}")));
                        let _ = events.send(AgentEvent::TurnEnded {
                            stop: StopReason::EndTurn,
                        });
                    }
                    AgentCommand::Interrupt => {
                        let _ = events.send(AgentEvent::TurnEnded {
                            stop: StopReason::Cancelled,
                        });
                    }
                    AgentCommand::SetConfigOption { change, value, .. } => {
                        let value = serde_json::to_value(&value).unwrap();
                        let event = if value["value"] == "locked" {
                            AgentEvent::ConfigRefused {
                                change,
                                error: "the model is locked".into(),
                            }
                        } else {
                            AgentEvent::ConfigOptions {
                                options: chosen(value["value"].as_str().unwrap_or_default()),
                                change: Some(change),
                            }
                        };
                        let _ = events.send(event);
                    }
                    AgentCommand::Deliver { .. } => {}
                    AgentCommand::ReadContext { read } => {
                        let breakdown = json!({
                            "used": 30,
                            "size": 100,
                            "parts": [{ "name": "Messages", "tokens": 30, "kind": "used" }],
                        });
                        let _ = events.send(AgentEvent::ContextRead {
                            read,
                            result: Ok(from(breakdown)),
                        });
                    }
                    AgentCommand::Mcp { read, ask } => {
                        let result = match ask {
                            McpAsk::List => McpAnswer::Servers(from(json!([
                                { "name": "docs", "status": "needs_sign_in", "actions": ["sign_in"] },
                            ]))),
                            McpAsk::Change { server, change } => McpAnswer::Changed {
                                sign_in_url: Some(format!("https://{server}/{change:?}")),
                            },
                        };
                        let _ = events.send(AgentEvent::McpAnswered {
                            read,
                            result: Ok(result),
                        });
                    }
                    AgentCommand::Withdraw { ids } => {
                        for id in ids {
                            let _ = events.send(AgentEvent::Recalled { id, recalled: true });
                        }
                    }
                }
            }
        });
        Box::pin(async move {
            Ok(Opened {
                link: AgentLink {
                    commands,
                    events: received,
                },
                history: Vec::new(),
                prompts: Vec::new(),
                session_id: None,
                config_options: models("small"),
            })
        })
    }
}

/// The model the scripted agent offers, set to `current`: "locked" is
/// listed, but the agent refuses it.
fn models(current: &str) -> Vec<acp_adapter::acp::v1::schema::SessionConfigOption> {
    serde_json::from_value(json!([{
        "id": "model",
        "name": "Model",
        "category": "model",
        "type": "select",
        "currentValue": current,
        "options": [
            { "value": "small", "name": "Small" },
            { "value": "large", "name": "Large" },
            { "value": "locked", "name": "Locked" },
        ],
    }]))
    .unwrap()
}

/// What the scripted agent offers once `value` is chosen: the large model
/// alone takes an effort, at "low" until one is chosen.
fn chosen(value: &str) -> Vec<acp_adapter::acp::v1::schema::SessionConfigOption> {
    let effort = match value {
        "large" => "low",
        "low" | "high" => value,
        _ => return models(value),
    };
    let mut options = models("large");
    options.push(
        serde_json::from_value(json!({
            "id": "effort",
            "name": "Effort",
            "category": "thought_level",
            "type": "select",
            "currentValue": effort,
            "options": [
                { "value": "low", "name": "Low" },
                { "value": "high", "name": "High" },
            ],
        }))
        .unwrap(),
    );
    options
}

/// The messages the webview has been sent, as JSON.
fn attach(chat: &Chat) -> Arc<Mutex<Vec<Value>>> {
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = seen.clone();
    chat.attach(Arc::new(move |message: ToUi| {
        sink.lock()
            .unwrap()
            .push(serde_json::to_value(message).unwrap());
    }));
    seen
}

fn said(seen: &Mutex<Vec<Value>>) -> Vec<String> {
    seen.lock()
        .unwrap()
        .iter()
        .filter(|m| m["type"] == "sessionUpdate")
        .filter_map(|m| {
            m["notification"]["update"]["content"]["text"]
                .as_str()
                .map(str::to_string)
        })
        .collect()
}

fn text(text: &str) -> Value {
    json!([{ "type": "text", "text": text }])
}

fn start() -> Chat {
    Chat::start_v2(|| Adapter::new(Scripted), std::env::temp_dir()).unwrap()
}

/// The same agent spoken to in ACP v1, as an agent that speaks only v1 is.
fn start_v1() -> Chat {
    Chat::start(Adapter::new(Scripted), std::env::temp_dir(), true).unwrap()
}

async fn until(what: impl Fn() -> bool) {
    tokio::time::timeout(TIMEOUT, async {
        while !what() {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("timed out");
}

#[tokio::test]
async fn the_session_opens_in_the_directory_with_the_agent_s_name() {
    let chat = start();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert!(!info.session_id.is_empty());
    assert_eq!(info.cwd, std::env::temp_dir());
    assert_eq!(info.agent["name"], "scripted");
}

/// How the session's last turn ended, as the `state_update` after it ran
/// said; none while it runs. (A session opens idle, before any turn.)
fn ended(seen: &Mutex<Vec<Value>>) -> Option<String> {
    let seen = seen.lock().unwrap();
    let states: Vec<&Value> = seen
        .iter()
        .map(|m| &m["notification"]["update"])
        .filter(|u| u["sessionUpdate"] == "state_update")
        .collect();
    let ran = states.iter().rposition(|u| u["state"] == "running")?;
    states[ran + 1..]
        .iter()
        .find(|u| u["state"] == "idle")
        .and_then(|u| u["stopReason"].as_str().map(str::to_string))
}

#[tokio::test]
async fn the_session_is_spoken_to_in_v2_and_says_its_revision() {
    let chat = start();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.protocol, 2);
    assert_eq!(
        info.acp["v2Revision"],
        acp_adapter::revision::SCHEMA_VERSION
    );
}

#[tokio::test]
async fn a_prompt_is_answered_with_its_message_and_its_turn_ends_idle() {
    let chat = start();
    let seen = attach(&chat);
    let response =
        tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, Some("k1".into())))
            .await
            .unwrap()
            .unwrap();
    assert!(response["messageId"].is_string());
    until(|| ended(&seen).is_some()).await;
    assert_eq!(ended(&seen).as_deref(), Some("end_turn"));
    assert_eq!(said(&seen), ["echo: hello"]);
}

#[tokio::test]
async fn a_prompt_resent_with_its_key_runs_once() {
    let chat = start();
    let first = tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, Some("k1".into())))
        .await
        .unwrap()
        .unwrap();
    let again = tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, Some("k1".into())))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(first["messageId"], again["messageId"]);
}

#[tokio::test]
async fn a_v1_agent_s_turn_ends_with_its_prompt_s_response() {
    let chat = start_v1();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.protocol, 1);
    let response = tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, None))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response["stopReason"], "end_turn");
}

#[tokio::test]
async fn messages_sent_before_the_webview_attaches_are_held_for_it() {
    // In v1 the prompt's answer comes after its words, so they are all sent by then.
    let chat = start_v1();
    tokio::time::timeout(TIMEOUT, chat.prompt(text("early"), None, None))
        .await
        .unwrap()
        .unwrap();
    let seen = attach(&chat);
    assert_eq!(said(&seen), ["echo: early"]);
}

#[tokio::test]
async fn a_permission_is_asked_of_the_webview_and_its_answer_reaches_the_agent() {
    let chat = start();
    let seen = attach(&chat);
    let prompting = chat.clone();
    let turn = tokio::spawn(async move { prompting.prompt(text("ask"), None, None).await });
    let asked = || {
        seen.lock()
            .unwrap()
            .iter()
            .find(|m| m["type"] == "requestPermission")
            .cloned()
    };
    until(|| asked().is_some()).await;
    let asked = asked().unwrap();
    assert!(asked["request"].to_string().contains("\"t1\""), "{asked}");
    let id = asked["id"].as_u64().unwrap();
    assert!(chat.answer(
        id,
        json!({ "outcome": { "outcome": "selected", "optionId": "allow" } })
    ));
    tokio::time::timeout(TIMEOUT, turn)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    until(|| ended(&seen).is_some()).await;
    assert_eq!(said(&seen), ["echo: ask", "answered: allow"]);
}

#[tokio::test]
async fn a_prompt_sent_during_a_turn_is_held_and_can_be_withdrawn() {
    let chat = start();
    let seen = attach(&chat);
    let first = chat.clone();
    let running = tokio::spawn(async move { first.prompt(text("hold"), None, None).await });
    until(|| said(&seen) == ["echo: hold"]).await;
    let second = chat.clone();
    let held = tokio::spawn(async move { second.prompt(text("later"), None, None).await });
    let listed = || {
        seen.lock()
            .unwrap()
            .iter()
            .rev()
            .find(|m| m["type"] == "queueChanged")
            .and_then(|m| m["prompts"][0]["promptId"].as_str().map(str::to_string))
    };
    until(|| listed().is_some()).await;
    let removed = tokio::time::timeout(TIMEOUT, chat.queue_remove(listed().unwrap()))
        .await
        .unwrap()
        .unwrap();
    assert!(removed);
    // A withdrawn prompt was never taken in: its request is answered as cancelled.
    let held = tokio::time::timeout(TIMEOUT, held)
        .await
        .unwrap()
        .unwrap()
        .unwrap_err();
    assert_eq!(held.code, -32800);
    tokio::time::timeout(TIMEOUT, running)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    chat.cancel();
    until(|| ended(&seen).is_some()).await;
    assert_eq!(ended(&seen).as_deref(), Some("cancelled"));
}

#[tokio::test]
async fn the_session_says_whether_the_agent_is_given_a_prompt_s_context() {
    for chat in [start(), start_v1()] {
        let info = tokio::time::timeout(TIMEOUT, chat.info())
            .await
            .unwrap()
            .unwrap();
        assert!(info.context, "protocol {}", info.protocol);
    }
}

#[tokio::test]
async fn a_prompt_s_context_reaches_the_agent_apart_from_its_text() {
    for (chat, key) in [(start(), Some("k1".to_string())), (start_v1(), None)] {
        let seen = attach(&chat);
        let meta = json!({ "acpAdapter": { "context": ["The timeline is empty."] } });
        tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), Some(meta), key))
            .await
            .unwrap()
            .unwrap();
        until(|| said(&seen).len() == 2).await;
        assert_eq!(
            said(&seen),
            ["context: The timeline is empty.", "echo: hello"]
        );
    }
}

#[tokio::test]
async fn the_session_says_how_the_agent_delivers_prompts_sent_during_a_turn() {
    for chat in [start(), start_v1()] {
        let info = tokio::time::timeout(TIMEOUT, chat.info())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            info.delivery,
            json!({ "now": "now", "next": "next", "recall": true }),
            "protocol {}",
            info.protocol
        );
    }
}

/// The delivery of the prompt the session queues last, as the page was told.
fn queued_last(seen: &Mutex<Vec<Value>>) -> Option<(String, String)> {
    let seen = seen.lock().unwrap();
    let prompt = &seen.iter().rev().find(|m| m["type"] == "queueChanged")?["prompts"][0];
    Some((
        prompt["promptId"].as_str()?.to_string(),
        prompt["delivery"].as_str()?.to_string(),
    ))
}

#[tokio::test]
async fn a_prompt_sent_next_during_a_turn_can_be_held_until_the_turn_ends() {
    let chat = start();
    let seen = attach(&chat);
    let first = chat.clone();
    let _running = tokio::spawn(async move { first.prompt(text("hold"), None, None).await });
    until(|| said(&seen) == ["echo: hold"]).await;
    let second = chat.clone();
    let _next = tokio::spawn(async move {
        let meta = json!({ "acpAdapter": { "delivery": "next" } });
        second.prompt(text("soon"), Some(meta), None).await
    });
    until(|| queued_last(&seen).is_some_and(|(_, d)| d == "next")).await;
    let (id, _) = queued_last(&seen).unwrap();

    let delivered = tokio::time::timeout(TIMEOUT, chat.queue_deliver(id, Delivery::Later))
        .await
        .unwrap()
        .unwrap();

    assert_eq!(delivered, Redelivery::Changed);
    until(|| queued_last(&seen).is_some_and(|(_, d)| d == "later")).await;
    chat.cancel();
}

#[tokio::test]
async fn a_failed_turn_reaches_the_page_with_the_reason_the_agent_gave() {
    let chat = start();
    let seen = attach(&chat);
    tokio::time::timeout(TIMEOUT, chat.prompt(text("fail"), None, Some("k1".into())))
        .await
        .unwrap()
        .unwrap();
    until(|| ended(&seen).is_some()).await;
    let seen = seen.lock().unwrap();
    let failed = seen
        .iter()
        .map(|m| &m["notification"]["update"])
        .find(|u| u["stopReason"] == "error")
        .expect("the turn ended in error");
    assert_eq!(failed["error"]["code"], -32603);
    assert_eq!(failed["error"]["data"], "the model is overloaded");
}

#[tokio::test]
async fn the_tokens_a_turn_spent_reach_the_page_with_its_end() {
    let chat = start();
    let seen = attach(&chat);
    tokio::time::timeout(TIMEOUT, chat.prompt(text("usage"), None, Some("k1".into())))
        .await
        .unwrap()
        .unwrap();
    until(|| ended(&seen).is_some()).await;
    let seen = seen.lock().unwrap();
    let idle = seen
        .iter()
        .map(|m| &m["notification"]["update"])
        .rfind(|u| u["sessionUpdate"] == "state_update" && u["state"] == "idle")
        .expect("the turn went idle");
    assert_eq!(
        idle["usage"],
        json!({
            "totalTokens": 1_350,
            "inputTokens": 1_200,
            "outputTokens": 150,
            "thoughtTokens": 40,
            "cachedReadTokens": 900,
            "cachedWriteTokens": 300,
        })
    );
}

/// The prompts the agent suggested the user sends next, as the page was
/// told them: the first suggestion's text, or none for a withdrawal.
fn suggested(seen: &Mutex<Vec<Value>>) -> Vec<Option<String>> {
    seen.lock()
        .unwrap()
        .iter()
        .map(|m| &m["notification"]["update"])
        .filter(|u| u["sessionUpdate"] == "prompt_suggestions_update")
        .map(|u| {
            u["suggestions"][0]["prompt"][0]["text"]
                .as_str()
                .map(str::to_string)
        })
        .collect()
}

#[tokio::test]
async fn the_prompt_the_agent_suggests_next_reaches_the_page_and_the_next_prompt_withdraws_it() {
    let chat = start();
    let seen = attach(&chat);
    tokio::time::timeout(
        TIMEOUT,
        chat.prompt(text("suggest"), None, Some("k1".into())),
    )
    .await
    .unwrap()
    .unwrap();
    until(|| !suggested(&seen).is_empty()).await;
    assert_eq!(suggested(&seen), [Some("run the tests".to_string())]);
    tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, Some("k2".into())))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(suggested(&seen), [Some("run the tests".to_string()), None]);
}

#[tokio::test]
async fn a_v1_agent_s_suggested_prompt_reaches_the_page_too() {
    let chat = start_v1();
    let seen = attach(&chat);
    tokio::time::timeout(TIMEOUT, chat.prompt(text("suggest"), None, None))
        .await
        .unwrap()
        .unwrap();
    until(|| !suggested(&seen).is_empty()).await;
    assert_eq!(suggested(&seen), [Some("run the tests".to_string())]);
}

#[tokio::test]
async fn a_v1_agent_s_failed_prompt_is_refused_with_the_reason_it_gave() {
    let chat = start_v1();
    let error = tokio::time::timeout(TIMEOUT, chat.prompt(text("fail"), None, None))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32603);
    assert_eq!(error.message, "Internal error");
    assert_eq!(error.data, Some(json!("the model is overloaded")));
}

#[tokio::test]
async fn a_prompt_that_is_not_content_is_refused() {
    let chat = start();
    let error = tokio::time::timeout(TIMEOUT, chat.prompt(json!("hi"), None, None))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32602);
}

/// An agent that refuses to open a session until it has been asked once
/// more, as Claude Code does until the user signs in in a terminal.
struct SignedOut {
    refused: Arc<Mutex<bool>>,
}

impl Backend for SignedOut {
    fn info(&self) -> AgentInfo {
        Scripted.info()
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        let mut refused = self.refused.lock().unwrap();
        if !*refused {
            *refused = true;
            return Box::pin(async { Err(acp_adapter::acp::Error::auth_required()) });
        }
        Scripted.open(open)
    }
}

#[tokio::test]
async fn a_session_that_needs_sign_in_opens_once_the_user_has_signed_in() {
    let backend = SignedOut {
        refused: Arc::new(Mutex::new(false)),
    };
    let chat = Chat::start(Adapter::new(backend), std::env::temp_dir(), true).unwrap();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert!(info.sign_in_required);
    assert_eq!(info.session_id, "");

    let error = tokio::time::timeout(TIMEOUT, chat.prompt(text("hi"), None, None))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32000);

    // Signed in in a terminal: nothing to tell the agent but to open the session.
    let info = tokio::time::timeout(TIMEOUT, chat.authenticate("claude-login".into()))
        .await
        .unwrap()
        .unwrap();
    assert!(!info.sign_in_required);
    assert!(!info.session_id.is_empty());
    let response = tokio::time::timeout(TIMEOUT, chat.prompt(text("hi"), None, None))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response["stopReason"], "end_turn");
}

/// What a [`Kept`] agent was asked besides prompts.
#[derive(Default)]
struct Seen {
    /// The sessions the agent was asked to open, and whether each continued one.
    opened: Vec<(String, bool)>,
    logged_out: bool,
    /// The titles the user gave the session, as the agent was asked to keep them.
    titled: Vec<String>,
    /// The sessions the agent was asked to fork.
    forked: Vec<String>,
}

/// The scripted agent, keeping a session's history to replay when it is
/// resumed and to copy when it is forked, and saying what it was asked.
#[derive(Clone)]
struct Kept {
    seen: Arc<Mutex<Seen>>,
}

impl Kept {
    fn new() -> Self {
        Self {
            seen: Arc::new(Mutex::new(Seen::default())),
        }
    }
}

impl Backend for Kept {
    fn info(&self) -> AgentInfo {
        AgentInfo {
            load_session: true,
            logout: true,
            image: true,
            set_title: true,
            fork_session: true,
            ..Scripted.info()
        }
    }

    fn logout(&self) -> BoxFuture<'static, Result<(), acp_adapter::acp::Error>> {
        self.seen.lock().unwrap().logged_out = true;
        Box::pin(async { Ok(()) })
    }

    fn set_title(
        &self,
        _session: acp_adapter::acp::v1::schema::SessionId,
        _cwd: Option<std::path::PathBuf>,
        title: String,
    ) -> BoxFuture<'static, Result<String, acp_adapter::acp::Error>> {
        self.seen.lock().unwrap().titled.push(title.clone());
        Box::pin(async move { Ok(title) })
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        self.seen
            .lock()
            .unwrap()
            .opened
            .push((open.session_id.0.to_string(), open.load));
        if let Some(from) = &open.fork {
            self.seen.lock().unwrap().forked.push(from.0.to_string());
        }
        // A fork starts with a copy of the history, as a session loaded does.
        let load = open.load || open.fork.is_some();
        let session = open.session_id.clone();
        let opening = Scripted.open(open);
        Box::pin(async move {
            let mut opened = opening.await?;
            if load {
                opened.history = vec![
                    (
                        session,
                        SessionUpdate::AgentMessageChunk(
                            ContentChunk::new("said before".to_string().into())
                                .message_id(MessageId::new("m-before")),
                        ),
                    )
                        .into(),
                ];
            }
            Ok(opened)
        })
    }
}

fn start_kept(agent: &Kept) -> Chat {
    let agent = agent.clone();
    Chat::start_v2(move || Adapter::new(agent.clone()), std::env::temp_dir()).unwrap()
}

fn updates(seen: &Mutex<Vec<Value>>) -> Vec<String> {
    seen.lock()
        .unwrap()
        .iter()
        .filter(|m| m["type"] == "sessionUpdate")
        .filter_map(|m| {
            m["notification"]["update"]["sessionUpdate"]
                .as_str()
                .map(str::to_string)
        })
        .collect()
}

/// Starts a turn that runs until it is stopped.
async fn hold(chat: &Chat, seen: &Mutex<Vec<Value>>) {
    tokio::time::timeout(TIMEOUT, chat.prompt(text("hold"), None, None))
        .await
        .unwrap()
        .unwrap();
    until(|| said(seen) == ["echo: hold"]).await;
}

#[tokio::test]
async fn closing_the_chat_closes_its_session() {
    let chat = start();
    let seen = attach(&chat);
    hold(&chat, &seen).await;
    tokio::time::timeout(TIMEOUT, chat.close())
        .await
        .unwrap()
        .unwrap();
    // The agent ended the turn as it closed the session, before it answered.
    assert_eq!(ended(&seen).as_deref(), Some("cancelled"));
    // Closed, the session takes no more prompts.
    let error = tokio::time::timeout(TIMEOUT, chat.prompt(text("hi"), None, None))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error, adroit_chat::bridge::UiError::closed());
}

#[tokio::test]
async fn the_last_chat_dropped_closes_its_session() {
    let chat = start();
    let seen = attach(&chat);
    hold(&chat, &seen).await;
    drop(chat);
    until(|| ended(&seen).is_some()).await;
    assert_eq!(ended(&seen).as_deref(), Some("cancelled"));
}

#[tokio::test]
async fn a_resumed_session_replays_its_history_before_it_takes_a_prompt() {
    let agent = Kept::new();
    let opening = agent.clone();
    let chat = Chat::resume_v2(
        move || Adapter::new(opening.clone()),
        std::env::temp_dir(),
        "s-earlier".into(),
    )
    .unwrap();
    let watched = attach(&chat);
    // Sent at once, before the session has opened.
    let response =
        tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, Some("k1".into())))
            .await
            .unwrap()
            .unwrap();
    assert!(response["messageId"].is_string());
    let info = chat.info().await.unwrap();
    assert_eq!(info.session_id, "s-earlier");
    assert_eq!(
        agent.seen.lock().unwrap().opened,
        [("s-earlier".to_string(), true)]
    );
    until(|| said(&watched).len() == 2).await;
    assert_eq!(said(&watched), ["said before", "echo: hello"]);
    let kinds = updates(&watched);
    let replayed = kinds
        .iter()
        .position(|k| k == "replay_complete")
        .expect("replay_complete");
    let echoed = kinds
        .iter()
        .rposition(|k| k == "agent_message_chunk")
        .unwrap();
    assert!(replayed < echoed, "{kinds:?}");
}

#[tokio::test]
async fn a_forked_session_replays_the_copy_under_its_own_id_before_it_takes_a_prompt() {
    let agent = Kept::new();
    let opening = agent.clone();
    let chat = Chat::fork_v2(
        move || Adapter::new(opening.clone()),
        std::env::temp_dir(),
        "s-earlier".into(),
    )
    .unwrap();
    let watched = attach(&chat);
    // Sent at once, before the copy has opened.
    let response = tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None, None))
        .await
        .unwrap()
        .unwrap();
    assert!(response["messageId"].is_string());
    let info = chat.info().await.unwrap();
    assert!(!info.session_id.is_empty());
    assert_ne!(info.session_id, "s-earlier");
    {
        let seen = agent.seen.lock().unwrap();
        assert_eq!(seen.forked, ["s-earlier"]);
        // The session forked is never opened itself.
        assert_eq!(seen.opened, [(info.session_id.clone(), false)]);
    }
    until(|| said(&watched).len() == 2).await;
    assert_eq!(said(&watched), ["said before", "echo: hello"]);
    let kinds = updates(&watched);
    let replayed = kinds
        .iter()
        .position(|k| k == "replay_complete")
        .expect("replay_complete");
    let echoed = kinds
        .iter()
        .rposition(|k| k == "agent_message_chunk")
        .unwrap();
    assert!(replayed < echoed, "{kinds:?}");
}

#[tokio::test]
async fn a_v1_agent_s_forked_session_opens_under_the_copy_s_id_with_its_history() {
    let agent = Kept::new();
    let chat = Chat::fork(
        Adapter::new(agent.clone()),
        std::env::temp_dir(),
        true,
        "s-earlier".into(),
    )
    .unwrap();
    let watched = attach(&chat);
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.protocol, 1);
    assert!(!info.session_id.is_empty());
    assert_ne!(info.session_id, "s-earlier");
    assert_eq!(agent.seen.lock().unwrap().forked, ["s-earlier"]);
    until(|| said(&watched) == ["said before"]).await;
}

#[tokio::test]
async fn an_agent_that_does_not_fork_says_so_and_opens_nothing() {
    let v2 = Chat::fork_v2(
        || Adapter::new(Scripted),
        std::env::temp_dir(),
        "s-earlier".into(),
    )
    .unwrap();
    let v1 = Chat::fork(
        Adapter::new(Scripted),
        std::env::temp_dir(),
        true,
        "s-earlier".into(),
    )
    .unwrap();
    for chat in [v2, v1] {
        let error = tokio::time::timeout(TIMEOUT, chat.info())
            .await
            .unwrap()
            .unwrap_err();
        assert_eq!(error.message, "the agent does not fork sessions");
    }
}

#[tokio::test]
async fn signing_out_asks_the_agent_to_log_out() {
    let agent = Kept::new();
    let chat = start_kept(&agent);
    tokio::time::timeout(TIMEOUT, chat.logout())
        .await
        .unwrap()
        .unwrap();
    assert!(agent.seen.lock().unwrap().logged_out);
}

#[tokio::test]
async fn an_agent_that_cannot_sign_out_says_so() {
    let chat = start();
    let error = tokio::time::timeout(TIMEOUT, chat.logout())
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32601);
}

#[tokio::test]
async fn the_session_says_whether_its_prompts_may_carry_images() {
    let plain = tokio::time::timeout(TIMEOUT, start().info())
        .await
        .unwrap()
        .unwrap();
    assert!(!plain.images);
    let agent = Kept::new();
    let seeing = tokio::time::timeout(TIMEOUT, start_kept(&agent).info())
        .await
        .unwrap()
        .unwrap();
    assert!(seeing.images);
    let v1 = tokio::time::timeout(TIMEOUT, start_v1().info())
        .await
        .unwrap()
        .unwrap();
    assert!(!v1.images);
}

/// The scripted agent, telling its commands as soon as the session opens,
/// before any prompt, as Claude Code through acp-adapter does.
struct Commanding;

impl Backend for Commanding {
    fn info(&self) -> AgentInfo {
        Scripted.info()
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        let session = open.session_id.clone();
        let opening = Scripted.open(open);
        Box::pin(async move {
            let mut opened = opening.await?;
            let (events, received) = mpsc::unbounded_channel();
            let mut inner = std::mem::replace(&mut opened.link.events, received);
            let commands: acp_adapter::acp::v1::schema::AvailableCommandsUpdate =
                serde_json::from_value(json!({
                    "availableCommands": [
                        { "name": "review", "description": "Review a pull request", "input": { "hint": "<pr>" } },
                        { "name": "compact", "description": "Compact the conversation" }
                    ]
                }))
                .unwrap();
            let _ = events.send(AgentEvent::Update {
                session,
                update: SessionUpdate::AvailableCommandsUpdate(commands),
            });
            tokio::spawn(async move {
                while let Some(event) = inner.recv().await {
                    if events.send(event).is_err() {
                        break;
                    }
                }
            });
            Ok(opened)
        })
    }
}

#[tokio::test]
async fn commands_told_as_the_session_opens_reach_a_page_that_attaches_later() {
    let chat = Chat::start_v2(|| Adapter::new(Commanding), std::env::temp_dir()).unwrap();
    tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    // No prompt yet; the page attaches after the session opened.
    tokio::time::sleep(Duration::from_millis(50)).await;
    let seen = attach(&chat);
    let commands = || {
        seen.lock()
            .unwrap()
            .iter()
            .map(|m| &m["notification"]["update"])
            .find(|u| u["sessionUpdate"] == "available_commands_update")
            .cloned()
    };
    until(|| commands().is_some()).await;
    let update = commands().unwrap();
    let listed = &update["availableCommands"];
    assert_eq!(listed[0]["name"], "review");
    assert_eq!(listed[0]["type"], "command");
    assert_eq!(listed[0]["input"]["hint"], "<pr>");
    assert_eq!(listed[1]["name"], "compact");
}

#[tokio::test]
async fn an_agent_that_cannot_rename_its_session_says_so() {
    let chat = start();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert!(!info.can_set_title);
    let error = tokio::time::timeout(TIMEOUT, chat.set_title("Login".into()))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32601);
}

#[tokio::test]
async fn an_agent_that_cannot_tell_what_fills_its_context_says_so() {
    let chat = start();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert!(!info.context_breakdown);
    let error = tokio::time::timeout(TIMEOUT, chat.read_context())
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32601);
}

/// The scripted agent, saying that it tells what fills its context window
/// and its MCP servers.
struct Telling;

impl Backend for Telling {
    fn info(&self) -> AgentInfo {
        Scripted.info()
    }

    fn tells_context(&self) -> bool {
        true
    }

    fn manages_mcp(&self) -> bool {
        true
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        Scripted.open(open)
    }
}

#[tokio::test]
async fn what_fills_the_context_is_read_from_an_agent_that_tells_it() {
    let chat = Chat::start_v2(|| Adapter::new(Telling), std::env::temp_dir()).unwrap();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert!(info.context_breakdown);
    let told = tokio::time::timeout(TIMEOUT, chat.read_context())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        told,
        json!({
            "used": 30,
            "size": 100,
            "parts": [{ "name": "Messages", "tokens": 30, "kind": "used" }],
        })
    );
}

#[tokio::test]
async fn the_agent_s_mcp_servers_are_read_and_changed_where_it_manages_them() {
    let chat = Chat::start_v2(|| Adapter::new(Telling), std::env::temp_dir()).unwrap();
    assert!(chat.info().await.unwrap().mcp);
    let told = tokio::time::timeout(TIMEOUT, chat.mcp_servers())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        told,
        json!({ "servers": [
            { "name": "docs", "status": "needs_sign_in", "actions": ["sign_in"] },
        ] })
    );
    let changed = tokio::time::timeout(
        TIMEOUT,
        chat.change_mcp_server("docs", json!({ "action": "sign_in" })),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(changed, json!({ "signInUrl": "https://docs/SignIn" }));
}

#[tokio::test]
async fn an_agent_that_manages_no_mcp_servers_says_so() {
    let chat = start();
    assert!(!chat.info().await.unwrap().mcp);
    for error in [
        chat.mcp_servers().await.unwrap_err(),
        chat.change_mcp_server("docs", json!({ "action": "enable" }))
            .await
            .unwrap_err(),
    ] {
        assert_eq!(error.code, -32601);
    }
}

#[tokio::test]
async fn the_session_opens_with_the_config_options_the_agent_offers() {
    let info = tokio::time::timeout(TIMEOUT, start().info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.config_options[0]["configId"], "model");
    assert_eq!(info.config_options[0]["currentValue"], "small");
}

fn start_with(defaults: &[(&str, &str)]) -> Chat {
    let defaults = defaults
        .iter()
        .map(|(id, value)| (id.to_string(), value.to_string()))
        .collect();
    Chat::start_v2_with(|| Adapter::new(Scripted), std::env::temp_dir(), defaults).unwrap()
}

#[tokio::test]
async fn a_new_session_opens_with_the_defaults_it_starts_with_applied() {
    let info = tokio::time::timeout(TIMEOUT, start_with(&[("model", "large")]).info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.config_options[0]["currentValue"], "large");
}

#[tokio::test]
async fn a_default_offered_only_once_another_is_set_is_applied_too() {
    let chat = start_with(&[("effort", "high"), ("model", "large")]);
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.config_options[0]["currentValue"], "large");
    assert_eq!(info.config_options[1]["currentValue"], "high");
}

#[tokio::test]
async fn a_default_the_agent_does_not_offer_or_list_or_refuses_is_passed_over() {
    for defaults in [
        [("effort", "high"), ("model", "huge")],
        [("model", "locked"), ("thinking", "on")],
    ] {
        let info = tokio::time::timeout(TIMEOUT, start_with(&defaults).info())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            info.config_options[0]["currentValue"], "small",
            "{defaults:?}"
        );
        assert!(!info.sign_in_required);
    }
}

#[tokio::test]
async fn a_config_change_is_answered_with_every_option_as_the_agent_then_has_them() {
    let chat = start();
    let response = tokio::time::timeout(TIMEOUT, chat.set_config_option("model", json!("large")))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response["configOptions"][0]["configId"], "model");
    assert_eq!(response["configOptions"][0]["currentValue"], "large");
}

#[tokio::test]
async fn a_config_change_the_agent_refuses_says_why() {
    let chat = start();
    let error = tokio::time::timeout(TIMEOUT, chat.set_config_option("model", json!("locked")))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32602);
    assert_eq!(error.data, Some(json!("the model is locked")));
}

#[tokio::test]
async fn a_config_change_to_a_value_the_option_does_not_list_is_refused() {
    let chat = start();
    let error = tokio::time::timeout(TIMEOUT, chat.set_config_option("model", json!("huge")))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.code, -32602);
}

#[tokio::test]
async fn a_v1_agent_s_config_change_is_answered_with_its_options_by_their_v1_id() {
    let chat = start_v1();
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(info.config_options[0]["id"], "model");
    let response = tokio::time::timeout(TIMEOUT, chat.set_config_option("model", json!("large")))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response["configOptions"][0]["id"], "model");
    assert_eq!(response["configOptions"][0]["currentValue"], "large");
    let error = tokio::time::timeout(TIMEOUT, chat.set_config_option("model", json!("locked")))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.data, Some(json!("the model is locked")));
}

#[tokio::test]
async fn a_session_renamed_keeps_its_title_with_the_agent_and_the_page_hears_it() {
    let agent = Kept::new();
    let chat = start_kept(&agent);
    let seen = attach(&chat);
    let info = tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert!(info.can_set_title);

    tokio::time::timeout(TIMEOUT, chat.set_title("Login".into()))
        .await
        .unwrap()
        .unwrap();

    assert_eq!(agent.seen.lock().unwrap().titled, ["Login"]);
    let titled = || {
        seen.lock()
            .unwrap()
            .iter()
            .map(|m| &m["notification"]["update"])
            .find(|u| u["sessionUpdate"] == "session_info_update")
            .cloned()
    };
    until(|| titled().is_some()).await;
    assert_eq!(titled().unwrap()["title"], "Login");
}

/// An agent that refuses to open a session until it is signed in with its
/// own method `key`, and offers a terminal method `login` beside it, as
/// Gemini CLI and Claude Code do through acp-adapter.
#[derive(Clone, Default)]
struct SignsIn {
    signed_in: Arc<Mutex<Vec<String>>>,
    /// The `_meta` each sign-in came with.
    metas: Arc<Mutex<Vec<Option<Value>>>>,
}

impl Backend for SignsIn {
    fn info(&self) -> AgentInfo {
        use acp_adapter::acp::v1::schema::{AuthMethod, AuthMethodAgent, AuthMethodTerminal};
        AgentInfo {
            auth_methods: vec![
                AuthMethod::Terminal(
                    AuthMethodTerminal::new("login", "Log in").args(vec!["--login".to_string()]),
                ),
                AuthMethod::Agent(
                    AuthMethodAgent::new("key", "API key").meta(
                        json!({ "api-key": { "provider": "google" } })
                            .as_object()
                            .cloned(),
                    ),
                ),
            ],
            ..Scripted.info()
        }
    }

    fn authenticate(
        &self,
        method: acp_adapter::acp::v1::schema::AuthMethodId,
        meta: Option<acp_adapter::acp::v1::schema::Meta>,
    ) -> BoxFuture<'static, Result<(), acp_adapter::acp::Error>> {
        self.signed_in.lock().unwrap().push(method.0.to_string());
        self.metas.lock().unwrap().push(meta.map(Value::Object));
        Box::pin(async { Ok(()) })
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        if self.signed_in.lock().unwrap().is_empty() {
            return Box::pin(async { Err(acp_adapter::acp::Error::auth_required()) });
        }
        Scripted.open(open)
    }
}

fn start_signing_in(agent: &SignsIn) -> Chat {
    let agent = agent.clone();
    Chat::start_v2(move || Adapter::new(agent.clone()), std::env::temp_dir())
        .unwrap()
        .with_terminal_invocation(adroit_chat::terminal::Invocation {
            program: "/opt/agent".into(),
            args: Vec::new(),
        })
}

#[tokio::test]
async fn a_v2_agent_s_sign_in_methods_reach_the_page_by_their_ids() {
    let agent = SignsIn::default();
    let info = tokio::time::timeout(TIMEOUT, start_signing_in(&agent).info())
        .await
        .unwrap()
        .unwrap();
    assert!(info.sign_in_required);
    assert_eq!(
        info.auth_methods,
        json!([
            {
                "id": "login",
                "name": "Log in",
                "type": "terminal",
                "args": ["--login"],
            },
            {
                "id": "key",
                "name": "API key",
                "type": "agent",
                "_meta": { "api-key": { "provider": "google" } },
            },
        ])
    );
}

#[tokio::test]
async fn signing_in_with_a_v2_agent_s_own_method_asks_the_agent_and_opens_the_session() {
    let agent = SignsIn::default();
    let chat = start_signing_in(&agent);
    let info = tokio::time::timeout(TIMEOUT, chat.authenticate("key".into()))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(*agent.signed_in.lock().unwrap(), ["key"]);
    assert!(!info.sign_in_required);
    let response = tokio::time::timeout(TIMEOUT, chat.prompt(text("hi"), None, None))
        .await
        .unwrap()
        .unwrap();
    assert!(response["messageId"].is_string());
}

#[tokio::test]
async fn a_sign_in_s_meta_goes_to_a_v2_agent_with_its_auth_login() {
    let agent = SignsIn::default();
    let chat = start_signing_in(&agent);
    tokio::time::timeout(
        TIMEOUT,
        chat.authenticate_with_meta("key".into(), Some(json!({ "api-key": "AIza-secret" }))),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(
        *agent.metas.lock().unwrap(),
        [Some(json!({ "api-key": "AIza-secret" }))]
    );
}

#[tokio::test]
async fn a_sign_in_s_meta_goes_to_a_v1_agent_with_its_authenticate() {
    let agent = SignsIn::default();
    let chat = Chat::start(Adapter::new(agent.clone()), std::env::temp_dir(), true).unwrap();
    let info = tokio::time::timeout(
        TIMEOUT,
        chat.authenticate_with_meta("key".into(), Some(json!({ "api-key": "AIza-secret" }))),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(!info.sign_in_required);
    assert_eq!(
        *agent.metas.lock().unwrap(),
        [Some(json!({ "api-key": "AIza-secret" }))]
    );
}

#[tokio::test]
async fn a_sign_in_without_meta_sends_the_agent_none() {
    let agent = SignsIn::default();
    let chat = start_signing_in(&agent);
    tokio::time::timeout(TIMEOUT, chat.authenticate("key".into()))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(*agent.metas.lock().unwrap(), [None]);
}

#[tokio::test]
async fn a_v2_agent_s_terminal_method_runs_the_agent_again_with_what_it_adds() {
    let agent = SignsIn::default();
    let chat = start_signing_in(&agent);
    tokio::time::timeout(TIMEOUT, chat.info())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        chat.terminal_command("login").as_deref(),
        Some("/opt/agent --login")
    );
    // Run in a terminal, the method is not the agent's to handle: the
    // session is only opened again.
    let refused = tokio::time::timeout(TIMEOUT, chat.authenticate("login".into()))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(refused.code, -32000);
    assert!(agent.signed_in.lock().unwrap().is_empty());
}

/// An ACP agent spoken to directly, without acp-adapter, that asks
/// permission when prompted and withdraws the ask with `$/cancel_request`
/// once `withdraw` is notified; the answer it then gets lands in `answered`.
struct Withdrawing {
    withdraw: Arc<Notify>,
    answered: Arc<Mutex<Option<Value>>>,
}

impl Withdrawing {
    fn new() -> Self {
        Self {
            withdraw: Arc::new(Notify::new()),
            answered: Arc::new(Mutex::new(None)),
        }
    }

    fn v1(&self) -> impl ConnectTo<Client> + use<> {
        let withdraw = self.withdraw.clone();
        let answered = self.answered.clone();
        Agent
            .v1()
            .on_receive_request(
                async |_: v1::InitializeRequest, responder, _cx| {
                    responder.respond(v1::InitializeResponse::new(ProtocolVersion::V1))
                },
                on_receive_request!(),
            )
            .on_receive_request(
                async |_: v1::NewSessionRequest, responder, _cx| {
                    responder.respond(v1::NewSessionResponse::new("s1"))
                },
                on_receive_request!(),
            )
            .on_receive_request(
                async move |prompt: v1::PromptRequest, responder, cx| {
                    let asked = cx.send_request(v1::RequestPermissionRequest::new(
                        prompt.session_id,
                        ToolCallUpdate::new("t1", ToolCallUpdateFields::new()),
                        vec![PermissionOption::new(
                            "allow",
                            "Allow",
                            PermissionOptionKind::AllowOnce,
                        )],
                    ));
                    let withdraw = withdraw.clone();
                    let answered = answered.clone();
                    cx.spawn(async move {
                        withdraw.notified().await;
                        asked.cancel()?;
                        let answer = asked.block_task().await?;
                        *answered.lock().unwrap() = Some(serde_json::to_value(answer).unwrap());
                        responder.respond(v1::PromptResponse::new(StopReason::Cancelled))
                    })
                },
                on_receive_request!(),
            )
    }

    fn v2(&self) -> impl ConnectTo<Client> + use<> {
        let withdraw = self.withdraw.clone();
        let answered = self.answered.clone();
        Agent
            .v2()
            .on_receive_request(
                async |_: v2::InitializeRequest, responder, _cx| {
                    responder.respond(from(json!({
                        "protocolVersion": 2,
                        "info": { "name": "withdrawing", "version": "0" },
                    })))
                },
                on_receive_request!(),
            )
            .on_receive_request(
                async |_: v2::NewSessionRequest, responder, _cx| {
                    responder.respond(from::<v2::NewSessionResponse>(json!({ "sessionId": "s1" })))
                },
                on_receive_request!(),
            )
            .on_receive_request(
                async move |prompt: v2::PromptRequest, responder, cx| {
                    let asked = cx.send_request(from::<v2::RequestPermissionRequest>(json!({
                        "sessionId": prompt.session_id.0,
                        "title": "Run ls",
                        "subject": { "type": "tool_call", "toolCall": { "toolCallId": "t1" } },
                        "options": [{ "optionId": "allow", "name": "Allow", "kind": "allow_once" }],
                    })));
                    let withdraw = withdraw.clone();
                    let answered = answered.clone();
                    cx.spawn(async move {
                        withdraw.notified().await;
                        asked.cancel()?;
                        let answer = asked.block_task().await?;
                        *answered.lock().unwrap() = Some(serde_json::to_value(answer).unwrap());
                        Ok(())
                    })?;
                    responder.respond(from::<v2::PromptResponse>(json!({ "messageId": "m1" })))
                },
                on_receive_request!(),
            )
    }
}

fn from<T: serde::de::DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).unwrap()
}

/// The page's ask is closed when its request is withdrawn, the agent is
/// answered as a cancelled request is, and the page's late answer is not taken.
async fn an_ask_withdrawn(chat: Chat, agent: &Withdrawing) {
    let seen = attach(&chat);
    let prompting = chat.clone();
    tokio::spawn(async move { prompting.prompt(text("go"), None, None).await });
    let of_type = |kind: &str| {
        seen.lock()
            .unwrap()
            .iter()
            .find(|m| m["type"] == kind)
            .cloned()
    };
    until(|| of_type("requestPermission").is_some()).await;
    let id = of_type("requestPermission").unwrap()["id"].clone();

    agent.withdraw.notify_one();

    until(|| of_type("withdrawn").is_some()).await;
    assert_eq!(
        of_type("withdrawn").unwrap(),
        json!({ "type": "withdrawn", "id": id })
    );
    until(|| agent.answered.lock().unwrap().is_some()).await;
    assert_eq!(
        agent.answered.lock().unwrap().clone().unwrap()["outcome"],
        json!({ "outcome": "cancelled" })
    );
    assert!(!chat.answer(
        id.as_u64().unwrap(),
        json!({ "outcome": { "outcome": "selected", "optionId": "allow" } })
    ));
}

#[tokio::test]
async fn an_ask_a_v2_agent_withdraws_is_closed_in_the_page() {
    let agent = Withdrawing::new();
    let make = {
        let agent = Withdrawing {
            withdraw: agent.withdraw.clone(),
            answered: agent.answered.clone(),
        };
        move || agent.v2()
    };
    an_ask_withdrawn(Chat::start_v2(make, std::env::temp_dir()).unwrap(), &agent).await;
}

#[tokio::test]
async fn an_ask_a_v1_agent_withdraws_is_closed_in_the_page() {
    let agent = Withdrawing::new();
    an_ask_withdrawn(
        Chat::start(agent.v1(), std::env::temp_dir(), false).unwrap(),
        &agent,
    )
    .await;
}

#[tokio::test]
async fn a_session_continued_or_forked_opens_with_the_defaults_it_starts_with_applied() {
    let defaults = || [("model".to_string(), "large".to_string())].into();
    let agent = Kept::new();
    let (resuming, forking) = (agent.clone(), agent.clone());
    let resumed = Chat::resume_v2_with(
        move || Adapter::new(resuming.clone()),
        std::env::temp_dir(),
        "s-earlier".into(),
        defaults(),
    )
    .unwrap();
    let forked = Chat::fork_v2_with(
        move || Adapter::new(forking.clone()),
        std::env::temp_dir(),
        "s-earlier".into(),
        defaults(),
    )
    .unwrap();
    for chat in [resumed, forked] {
        let info = tokio::time::timeout(TIMEOUT, chat.info())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(info.config_options[0]["currentValue"], "large");
    }
}
