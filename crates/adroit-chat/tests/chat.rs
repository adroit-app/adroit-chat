//! The Chat's ACP client as the webview sees it, with a scripted agent
//! behind acp-adapter, in-process: no window, no port, no program started.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use acp_adapter::acp::BoxFuture;
use acp_adapter::acp::v1::schema::{
    ContentBlock, ContentChunk, PermissionOption, PermissionOptionKind, SessionUpdate, StopReason,
    ToolCallUpdate, ToolCallUpdateFields,
};
use acp_adapter::adapter::{
    Adapter, AgentCommand, AgentEvent, AgentInfo, AgentLink, Answer, AskId, Backend, Open, Opened,
    Question,
};
use adroit_chat::Chat;
use adroit_chat::bridge::ToUi;
use serde_json::{Value, json};
use tokio::sync::mpsc;

const TIMEOUT: Duration = Duration::from_secs(10);

/// An agent that echoes each prompt, asks permission when told "ask", and
/// holds its turn when told "hold" until the next prompt is withdrawn.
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
        }
    }

    fn open(&self, open: Open) -> BoxFuture<'static, Result<Opened, acp_adapter::acp::Error>> {
        let (commands, mut commanded) = mpsc::unbounded_channel::<AgentCommand>();
        let (events, received) = mpsc::unbounded_channel();
        let session = open.session_id.clone();
        tokio::spawn(async move {
            let say = |text: String| AgentEvent::Update {
                session: session.clone(),
                update: SessionUpdate::AgentMessageChunk(ContentChunk::new(text.into())),
            };
            while let Some(command) = commanded.recv().await {
                match command {
                    AgentCommand::Prompt { id, prompt } => {
                        let _ = events.send(AgentEvent::Taken { id });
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
            })
        })
    }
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

#[tokio::test]
async fn a_prompt_s_words_reach_the_webview_and_its_turn_ends() {
    let chat = start();
    let seen = attach(&chat);
    let response = tokio::time::timeout(TIMEOUT, chat.prompt(text("hello"), None))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response["stopReason"], "end_turn");
    until(|| !said(&seen).is_empty()).await;
    assert_eq!(said(&seen), ["echo: hello"]);
}

#[tokio::test]
async fn messages_sent_before_the_webview_attaches_are_held_for_it() {
    let chat = start();
    tokio::time::timeout(TIMEOUT, chat.prompt(text("early"), None))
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
    let turn = tokio::spawn(async move { prompting.prompt(text("ask"), None).await });
    let asked = || {
        seen.lock()
            .unwrap()
            .iter()
            .find(|m| m["type"] == "requestPermission")
            .cloned()
    };
    until(|| asked().is_some()).await;
    let asked = asked().unwrap();
    assert_eq!(asked["request"]["toolCall"]["toolCallId"], "t1");
    let id = asked["id"].as_u64().unwrap();
    assert!(chat.answer(
        id,
        json!({ "outcome": { "outcome": "selected", "optionId": "allow" } })
    ));
    let response = tokio::time::timeout(TIMEOUT, turn)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert_eq!(response["stopReason"], "end_turn");
    assert_eq!(said(&seen), ["echo: ask", "answered: allow"]);
}

#[tokio::test]
async fn a_prompt_sent_during_a_turn_is_held_and_can_be_withdrawn() {
    let chat = start();
    let seen = attach(&chat);
    let first = chat.clone();
    let running = tokio::spawn(async move { first.prompt(text("hold"), None).await });
    until(|| said(&seen) == ["echo: hold"]).await;
    let second = chat.clone();
    let held = tokio::spawn(async move { second.prompt(text("later"), None).await });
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
    let held = tokio::time::timeout(TIMEOUT, held)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert_eq!(held["stopReason"], "cancelled");
    chat.cancel();
    let running = tokio::time::timeout(TIMEOUT, running)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert_eq!(running["stopReason"], "cancelled");
}

#[tokio::test]
async fn a_prompt_that_is_not_content_is_refused() {
    let chat = start();
    let error = tokio::time::timeout(TIMEOUT, chat.prompt(json!("hi"), None))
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

    let error = tokio::time::timeout(TIMEOUT, chat.prompt(text("hi"), None))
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
    let response = tokio::time::timeout(TIMEOUT, chat.prompt(text("hi"), None))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response["stopReason"], "end_turn");
}
