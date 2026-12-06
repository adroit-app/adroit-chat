//! acp-adapter's usage-limits notification, as the Chat's v1 client takes
//! it. Kept apart from the other tests: it reads what the ACP SDK logs, which
//! takes the process's one tracing subscriber.

use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use acp_adapter::acp::schema::ProtocolVersion;
use acp_adapter::acp::v1::schema as v1;
use acp_adapter::acp::{Agent, Client, ConnectTo, on_receive_request};
use acp_adapter::adapter::ext::UsageLimitsChangedNotification;
use adroit_chat::Chat;
use adroit_chat::bridge::ToUi;
use serde_json::{Value, json};

const TIMEOUT: Duration = Duration::from_secs(10);

/// More notifications than the SDK parks for a session handler not yet
/// registered.
const MANY: usize = 1100;

/// Everything logged while the tests run.
#[derive(Clone, Default)]
struct Logged(Arc<Mutex<Vec<u8>>>);

impl Write for Logged {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Logged {
    fn text(&self) -> String {
        String::from_utf8_lossy(&self.0.lock().unwrap()).into_owned()
    }
}

fn from<T: serde::de::DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).unwrap()
}

/// A v1 agent that tells its usage limits `MANY` times as it answers a
/// prompt, then says "done".
fn telling_usage() -> impl ConnectTo<Client> {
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
            async |prompt: v1::PromptRequest, responder, cx| {
                for _ in 0..MANY {
                    cx.send_notification(from::<UsageLimitsChangedNotification>(json!({
                        "sessionId": prompt.session_id.0,
                        "agent": "claude",
                        "limits": [{
                            "label": "5h",
                            "window": { "type": "rolling", "minutes": 300 },
                            "percent": 42.0,
                            "severity": "normal",
                        }],
                    })))?;
                }
                cx.send_notification(from::<v1::SessionNotification>(json!({
                    "sessionId": prompt.session_id.0,
                    "update": {
                        "sessionUpdate": "agent_message_chunk",
                        "content": { "type": "text", "text": "done" },
                    },
                })))?;
                responder.respond(v1::PromptResponse::new(v1::StopReason::EndTurn))
            },
            on_receive_request!(),
        )
}

#[tokio::test]
async fn a_v1_agent_s_usage_limits_are_taken_and_nothing_reaches_the_page() {
    let logged = Logged::default();
    let writer = logged.clone();
    tracing_subscriber::fmt()
        .with_writer(move || writer.clone())
        .with_max_level(tracing::Level::WARN)
        .with_ansi(false)
        .init();
    let chat = Chat::start(telling_usage(), std::env::temp_dir(), true).unwrap();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = seen.clone();
    chat.attach(Arc::new(move |message: ToUi| {
        sink.lock()
            .unwrap()
            .push(serde_json::to_value(message).unwrap());
    }));

    let response = tokio::time::timeout(
        TIMEOUT,
        chat.prompt(json!([{ "type": "text", "text": "go" }]), None, None),
    )
    .await
    .unwrap()
    .unwrap();

    assert_eq!(response["stopReason"], "end_turn");
    let seen = seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 1, "{seen:?}");
    assert_eq!(seen[0]["notification"]["update"]["content"]["text"], "done");
    let logged = logged.text();
    assert!(!logged.contains("Parked-message limit"), "{logged}");
}
