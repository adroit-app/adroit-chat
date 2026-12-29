//! What the agent is doing, as acp-adapter tells it between the session's
//! updates, on its way to the page. The agents here tell it by the method's
//! name alone, as any version of acp-adapter that has it does.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use acp_adapter::acp::schema::ProtocolVersion;
use acp_adapter::acp::v1::schema as v1;
use acp_adapter::acp::v2::schema as v2;
use acp_adapter::acp::{Agent, Client, ConnectTo, on_receive_request};
use adroit_chat::Chat;
use adroit_chat::bridge::ToUi;
use agent_client_protocol::UntypedMessage;
use pretty_assertions::assert_eq;
use serde_json::{Value, json};

const TIMEOUT: Duration = Duration::from_secs(10);

/// What the agents tell as they answer a prompt, in order.
fn activities() -> Vec<Value> {
    vec![
        json!({ "type": "thinking", "startedAt": 1_796_489_629_100_u64, "tokens": 350 }),
        json!({
            "type": "tool_input",
            "name": "Write",
            "kind": "edit",
            "path": "/work/mock.html",
            "lines": 312,
            "startedAt": 1_796_489_629_100_u64,
        }),
        json!({ "type": "not known yet", "startedAt": 1 }),
        Value::Null,
    ]
}

fn told(activity: Value) -> UntypedMessage {
    UntypedMessage::new(
        "_acp-adapter/session/activity",
        json!({ "sessionId": "s1", "activity": activity }),
    )
    .unwrap()
}

fn telling_in_v1() -> impl ConnectTo<Client> {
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
            async |_: v1::PromptRequest, responder, cx| {
                for activity in activities() {
                    cx.send_notification(told(activity))?;
                }
                responder.respond(v1::PromptResponse::new(v1::StopReason::EndTurn))
            },
            on_receive_request!(),
        )
}

fn telling_in_v2() -> impl ConnectTo<Client> {
    Agent
        .v2()
        .on_receive_request(
            async |request: v2::InitializeRequest, responder, _cx| {
                responder.respond(v2::InitializeResponse::new(
                    request.protocol_version,
                    v2::Implementation::new("telling", "0"),
                ))
            },
            on_receive_request!(),
        )
        .on_receive_request(
            async |_: v2::NewSessionRequest, responder, _cx| {
                responder.respond(v2::NewSessionResponse::new("s1"))
            },
            on_receive_request!(),
        )
        .on_receive_request(
            async |_: v2::PromptRequest, responder, cx| {
                for activity in activities() {
                    cx.send_notification(told(activity))?;
                }
                responder.respond(v2::PromptResponse::new("u1"))
            },
            on_receive_request!(),
        )
}

async fn what_the_page_is_told(chat: Chat) -> Vec<Value> {
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = seen.clone();
    chat.attach(Arc::new(move |message: ToUi| {
        sink.lock()
            .unwrap()
            .push(serde_json::to_value(message).unwrap());
    }));
    tokio::time::timeout(
        TIMEOUT,
        chat.prompt(json!([{ "type": "text", "text": "go" }]), None, None),
    )
    .await
    .unwrap()
    .unwrap();
    let seen = seen.lock().unwrap();
    seen.iter()
        .filter(|m| m["type"] == "activityChanged")
        .cloned()
        .collect()
}

#[tokio::test]
async fn each_activity_reaches_the_page_as_the_agent_told_it() {
    let expected: Vec<Value> = activities()
        .into_iter()
        .map(|activity| {
            json!({ "type": "activityChanged", "sessionId": "s1", "activity": activity })
        })
        .collect();
    let v1 = Chat::start(telling_in_v1(), std::env::temp_dir(), true).unwrap();
    assert_eq!(what_the_page_is_told(v1).await, expected);
    let v2 = Chat::start_v2(telling_in_v2, std::env::temp_dir()).unwrap();
    assert_eq!(what_the_page_is_told(v2).await, expected);
}
