//! What crosses between the webview and the ACP client: the messages the
//! Chat is sent, and the calls it makes turned into ACP requests. Pure, so
//! that the shape the webview relies on is pinned by tests here.

use std::collections::{BTreeMap, HashMap};

use acp_adapter::acp::v1::schema::{
    CreateElicitationResponse, PromptRequest, RequestPermissionOutcome, RequestPermissionResponse,
    SessionId,
};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::sync::oneshot;

/// A message for the Chat in the page, from the in-process client. Its JSON
/// is what the page's connection to that client reads.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ToUi {
    /// `session/update`, as the agent sent it.
    SessionUpdate { notification: Value },
    /// `session/request_permission`, answered by `answer` with `id`.
    RequestPermission { id: u64, request: Value },
    /// `elicitation/create`, answered by `answer` with `id`.
    CreateElicitation { id: u64, request: Value },
    /// The agent withdrew the ask `id` (`$/cancel_request`): it no longer
    /// waits on it, and an answer to it is not taken.
    Withdrawn { id: u64 },
    /// `_acp-adapter/queue/changed`: the prompts the session holds.
    #[serde(rename_all = "camelCase")]
    QueueChanged { session_id: String, prompts: Value },
    /// `_acp-adapter/session/activity`: what the agent does that no update
    /// tells of yet, null once that is over.
    #[serde(rename_all = "camelCase")]
    ActivityChanged { session_id: String, activity: Value },
    /// `auth/status_update`: whether, and as whom, the agent is signed in.
    AuthStatus { status: Value },
    /// The connection to the agent ended, with why when it failed.
    Closed { error: Option<String> },
}

impl ToUi {
    /// `message` as the webview takes it: one of ACP's own messages, turned
    /// into JSON as the protocol writes it.
    pub fn json<T: Serialize>(message: &T) -> Value {
        serde_json::to_value(message).unwrap_or(Value::Null)
    }
}

/// A call from the webview that cannot be made as it came, as JSON-RPC
/// writes an error: the page reads its code, its message and its data,
/// where the agent says why under the generic message.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct UiError {
    pub code: i64,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

impl UiError {
    /// JSON-RPC's invalid params, as the agent would have answered.
    pub fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: -32602,
            message: message.into(),
            data: None,
        }
    }

    /// An ACP error as the agent answered it, its data with it.
    pub fn from_acp(error: &acp_adapter::acp::Error) -> Self {
        let value = serde_json::to_value(error).unwrap_or(Value::Null);
        Self {
            code: value["code"].as_i64().unwrap_or(-32603),
            message: value["message"]
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| error.to_string()),
            data: value.get("data").filter(|data| !data.is_null()).cloned(),
        }
    }

    /// Logs the error at debug, as the answer to `request`; never the
    /// request's own params, which may hold the user's words or a key.
    pub fn log(&self, request: &str) {
        tracing::debug!(
            request,
            code = self.code,
            message = %self.message,
            data = %self.data.as_ref().unwrap_or(&serde_json::Value::Null),
            "a request to the agent failed"
        );
    }

    /// ACP's `auth_required`: the agent needs the user to sign in.
    pub fn auth_required() -> Self {
        Self {
            code: AUTH_REQUIRED,
            message: "Authentication required".into(),
            data: None,
        }
    }

    /// JSON-RPC's method not found: the agent has no `method`.
    pub fn not_found(method: &str) -> Self {
        Self {
            code: -32601,
            message: format!("the agent has no {method}"),
            data: None,
        }
    }

    /// The connection to the agent is gone.
    pub fn closed() -> Self {
        Self {
            code: -32603,
            message: "the agent's connection has ended".into(),
            data: None,
        }
    }
}

/// JSON-RPC's `auth_required`, as ACP answers a client that has to sign in first.
pub const AUTH_REQUIRED: i64 = -32000;

/// Whether `error` is the agent asking the user to sign in.
pub fn is_auth_required(error: &acp_adapter::acp::Error) -> bool {
    UiError::from_acp(error).code == AUTH_REQUIRED
}

/// The error a v2 `session/update` reports a turn ended in, if it is one:
/// a v2 agent answers the prompt at once and tells how its turn went here.
pub fn turn_error(notification: &Value) -> Option<UiError> {
    let update = &notification["update"];
    if update["sessionUpdate"] != "state_update"
        || update["state"] != "idle"
        || update["stopReason"] != "error"
    {
        return None;
    }
    let error = &update["error"];
    Some(UiError {
        code: error["code"].as_i64().unwrap_or(-32603),
        message: error["message"]
            .as_str()
            .unwrap_or("the turn ended in error")
            .to_string(),
        data: error.get("data").filter(|data| !data.is_null()).cloned(),
    })
}

/// Whether `method_id` in the agent's `authMethods` is one the agent
/// handles itself (`authenticate`), rather than one the user runs in a terminal.
pub fn is_agent_method(methods: &Value, method_id: &str) -> bool {
    methods
        .as_array()
        .into_iter()
        .flatten()
        .find(|m| m["id"] == method_id)
        .is_some_and(|m| m["type"].is_null() || m["type"] == "agent")
}

/// The params of a sign-in with `method_id` (`authenticate`, `auth/login`),
/// with `meta` as its `_meta` when the page gave one.
pub fn sign_in_params(method_id: &str, meta: Option<Value>) -> Value {
    let mut params = json!({ "methodId": method_id });
    if let Some(meta) = meta {
        params["_meta"] = meta;
    }
    params
}

/// A v2 agent's `authMethods` in the shape the page and [`terminal_method`]
/// read, which is v1's: each method's id as `id`, and a terminal method's
/// `env` as an object of names to values.
pub fn methods_from_v2(methods: &Value) -> Value {
    let Some(methods) = methods.as_array() else {
        return Value::Array(Vec::new());
    };
    methods
        .iter()
        .map(|method| {
            let mut method = method.clone();
            let Some(fields) = method.as_object_mut() else {
                return method;
            };
            if let Some(id) = fields.remove("methodId") {
                fields.insert("id".into(), id);
            }
            if let Some(Value::Array(env)) = fields.get("env") {
                let env = env
                    .iter()
                    .filter_map(|var| {
                        Some((var["name"].as_str()?.to_string(), var["value"].clone()))
                    })
                    .collect();
                fields.insert("env".into(), Value::Object(env));
            }
            method
        })
        .collect()
}

/// What a terminal sign-in method adds to the command the agent was started
/// as: arguments after its own, and variables set over its environment.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TerminalMethod {
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
}

/// The terminal method `method_id`; none for any other method.
pub fn terminal_method(methods: &Value, method_id: &str) -> Option<TerminalMethod> {
    let method = methods
        .as_array()?
        .iter()
        .find(|m| m["id"] == method_id && m["type"] == "terminal")?;
    Some(TerminalMethod {
        args: method["args"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|a| a.as_str().map(str::to_string))
            .collect(),
        env: method["env"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_string())))
            .collect(),
    })
}

/// `session/prompt` for `session` from the Chat's prompt and `_meta`, which
/// carries acp-adapter's `idempotencyKey` and `acpAdapter.delivery`.
pub fn prompt_request(
    session: &SessionId,
    prompt: Value,
    meta: Option<Value>,
) -> Result<PromptRequest, UiError> {
    let mut request = json!({ "sessionId": session.0, "prompt": prompt });
    if let Some(meta) = meta.filter(|m| !m.is_null()) {
        if !meta.is_object() {
            return Err(UiError::invalid("_meta must be an object"));
        }
        request["_meta"] = meta;
    }
    serde_json::from_value(request).map_err(|error| UiError::invalid(error.to_string()))
}

/// The params of `session/set_config_option` setting `config_id` to
/// `value`: a boolean is typed as one; a value id is typed `id` on v2, and
/// untyped on v1, which reads a value without a type as an id.
pub fn config_change(session: &str, config_id: &str, value: Value, v2: bool) -> Value {
    let typed = if value.is_boolean() {
        Some("boolean")
    } else {
        v2.then_some("id")
    };
    let mut change = json!({ "sessionId": session, "configId": config_id, "value": value });
    if let Some(typed) = typed {
        change["type"] = json!(typed);
    }
    change
}

/// The Chat's answer, as the protocol's response `T`; `fallback` (a
/// cancelling answer) when there is none or it is not one the Chat could
/// have meant, so the agent never waits on it.
pub fn answer_or<T: serde::de::DeserializeOwned>(answer: Option<Value>, fallback: Value) -> T {
    answer
        .and_then(|answer| serde_json::from_value(answer).ok())
        .unwrap_or_else(|| serde_json::from_value(fallback).expect("a fallback answer"))
}

/// The Chat's answer to a permission request; one it could not have meant,
/// or none, cancels the request, so the agent never waits on it.
pub fn permission_response(answer: Option<Value>) -> RequestPermissionResponse {
    answer
        .and_then(|answer| serde_json::from_value(answer).ok())
        .unwrap_or_else(|| RequestPermissionResponse::new(RequestPermissionOutcome::Cancelled))
}

/// The Chat's answer to an elicitation; one it could not have meant, or
/// none, cancels it.
pub fn elicitation_response(answer: Option<Value>) -> CreateElicitationResponse {
    answer
        .and_then(|answer| serde_json::from_value(answer).ok())
        .unwrap_or_else(|| {
            serde_json::from_value(json!({ "action": "cancel" })).expect("a cancel response")
        })
}

/// The agent's questions waiting for the Chat's answer, by the id the Chat
/// answers with.
#[derive(Default)]
pub struct Asks {
    next: u64,
    waiting: HashMap<u64, oneshot::Sender<Option<Value>>>,
}

impl Asks {
    /// A new question: its id, and where its answer arrives. `None` arrives
    /// when it is dropped unanswered.
    pub fn ask(&mut self) -> (u64, oneshot::Receiver<Option<Value>>) {
        let id = self.next;
        self.next += 1;
        let (tx, rx) = oneshot::channel();
        self.waiting.insert(id, tx);
        (id, rx)
    }

    /// Answers question `id`; false when no question is waiting under it.
    pub fn answer(&mut self, id: u64, answer: Value) -> bool {
        match self.waiting.remove(&id) {
            Some(tx) => tx.send(Some(answer)).is_ok(),
            None => false,
        }
    }

    /// Takes question `id` off the waiting ones without an answer; false when
    /// none is waiting under it.
    pub fn withdraw(&mut self, id: u64) -> bool {
        self.waiting.remove(&id).is_some()
    }

    /// Drops every question unanswered, as when the Chat goes away.
    pub fn drop_all(&mut self) {
        for (_, tx) in self.waiting.drain() {
            let _ = tx.send(None);
        }
    }
}

/// The changes that set the session's config options `options` (as the
/// agent gave them, by `configId` or v1's `id`) to `defaults`, by option id:
/// only those the agent offers, to a value it lists, that are not so already.
pub fn default_changes(
    options: &Value,
    defaults: &BTreeMap<String, String>,
) -> Vec<(String, Value)> {
    let offered = options.as_array().into_iter().flatten();
    offered
        .filter_map(|option| {
            let id = option["configId"].as_str().or(option["id"].as_str())?;
            let wanted = defaults.get(id)?;
            let value = match option["type"].as_str() {
                Some("boolean") => json!(wanted.parse::<bool>().ok()?),
                Some("select") => {
                    let listed = option["options"].as_array().into_iter().flatten();
                    let values = listed.flat_map(|entry| match entry["options"].as_array() {
                        Some(grouped) => grouped.iter().map(|o| &o["value"]).collect(),
                        None => vec![&entry["value"]],
                    });
                    let found = values.into_iter().any(|value| value == wanted.as_str());
                    found.then(|| json!(wanted))?
                }
                _ => return None,
            };
            (option["currentValue"] != value).then(|| (id.to_string(), value))
        })
        .collect()
}

/// `options` as a session set up with `defaults` starts with them: each at
/// its default, where [`default_changes`] would set it.
pub fn with_defaults(mut options: Value, defaults: &BTreeMap<String, String>) -> Value {
    let changes: BTreeMap<String, Value> =
        default_changes(&options, defaults).into_iter().collect();
    for option in options.as_array_mut().into_iter().flatten() {
        let changed = option["configId"].as_str().and_then(|id| changes.get(id));
        if let Some(value) = changed.cloned() {
            option["currentValue"] = value;
        }
    }
    options
}

#[cfg(test)]
mod tests {
    use super::*;
    use acp_adapter::acp::v1::schema::{ContentBlock, ElicitationAction};
    use pretty_assertions::assert_eq;

    #[test]
    fn defaults_set_only_the_options_offered_to_values_listed_that_differ() {
        let options = json!([
            { "configId": "model", "type": "select", "currentValue": "small",
              "options": [{ "value": "small" }, { "value": "large" }] },
            { "configId": "mode", "type": "select", "currentValue": "default",
              "options": [{ "groupId": "g", "options": [{ "value": "default" }, { "value": "plan" }] }] },
            { "id": "fast", "type": "boolean", "currentValue": false },
            { "configId": "effort", "type": "select", "currentValue": "low",
              "options": [{ "value": "low" }] }
        ]);
        let defaults: BTreeMap<String, String> = [
            ("model", "large"),
            ("mode", "plan"),
            ("fast", "true"),
            ("effort", "high"),
            ("thinking", "on"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        assert_eq!(
            default_changes(&options, &defaults),
            [
                ("model".to_string(), json!("large")),
                ("mode".to_string(), json!("plan")),
                ("fast".to_string(), json!(true)),
            ]
        );
        let already: BTreeMap<String, String> = [("model".to_string(), "small".to_string())].into();
        assert_eq!(default_changes(&options, &already), []);
        assert_eq!(default_changes(&Value::Null, &defaults), []);
    }

    #[test]
    fn options_with_defaults_stand_at_those_the_agent_lists() {
        let model = |current: &str| {
            json!([{ "configId": "model", "type": "select", "currentValue": current,
                     "options": [{ "value": "small" }, { "value": "large" }] }])
        };
        let defaults = |value: &str| BTreeMap::from([("model".to_string(), value.to_string())]);
        assert_eq!(
            with_defaults(model("small"), &defaults("large")),
            model("large")
        );
        assert_eq!(
            with_defaults(model("small"), &defaults("gone")),
            model("small")
        );
    }

    fn session() -> SessionId {
        SessionId::new("s1")
    }

    fn methods() -> Value {
        json!([
            { "id": "claude-login", "name": "Claude", "type": "terminal", "args": ["--login"] },
            { "id": "key", "name": "API key" },
            { "id": "agent", "name": "Agent", "type": "agent" }
        ])
    }

    #[test]
    fn a_config_change_types_its_value_as_each_version_reads_it() {
        assert_eq!(
            config_change("s1", "model", json!("large"), true),
            json!({ "sessionId": "s1", "configId": "model", "type": "id", "value": "large" })
        );
        assert_eq!(
            config_change("s1", "model", json!("large"), false),
            json!({ "sessionId": "s1", "configId": "model", "value": "large" })
        );
        for v2 in [true, false] {
            assert_eq!(
                config_change("s1", "fast", json!(true), v2),
                json!({ "sessionId": "s1", "configId": "fast", "type": "boolean", "value": true })
            );
        }
    }

    #[test]
    fn an_agent_error_reaches_the_page_with_its_code_message_and_data() {
        let dropped =
            acp_adapter::acp::Error::internal_error().data(json!({ "method": "session/prompt" }));
        assert_eq!(
            serde_json::to_value(UiError::from_acp(&dropped)).unwrap(),
            json!({
                "code": -32603,
                "message": "Internal error",
                "data": { "method": "session/prompt" }
            })
        );
        let refused = acp_adapter::acp::Error::invalid_params().data("the model is locked");
        assert_eq!(
            UiError::from_acp(&refused).data,
            Some(json!("the model is locked"))
        );
    }

    #[test]
    fn an_error_without_data_reaches_the_page_without_the_field() {
        let bare = acp_adapter::acp::Error::invalid_params();
        assert_eq!(
            serde_json::to_value(UiError::from_acp(&bare)).unwrap(),
            json!({ "code": -32602, "message": "Invalid params" })
        );
        assert_eq!(
            serde_json::to_value(UiError::closed()).unwrap(),
            json!({ "code": -32603, "message": "the agent's connection has ended" })
        );
    }

    #[test]
    fn a_turn_that_ended_in_error_gives_the_error_the_agent_reported() {
        let failed = json!({
            "sessionId": "s1",
            "update": {
                "sessionUpdate": "state_update",
                "state": "idle",
                "stopReason": "error",
                "error": { "code": -32603, "message": "Internal error", "data": "overloaded" }
            }
        });
        assert_eq!(
            turn_error(&failed),
            Some(UiError {
                code: -32603,
                message: "Internal error".into(),
                data: Some(json!("overloaded")),
            })
        );
    }

    #[test]
    fn a_turn_that_ended_well_or_still_runs_gives_no_error() {
        for update in [
            json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" }),
            json!({ "sessionUpdate": "state_update", "state": "running" }),
            json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "error" } }),
        ] {
            assert_eq!(
                turn_error(&json!({ "sessionId": "s1", "update": update })),
                None
            );
        }
    }

    #[test]
    fn a_turn_that_ended_in_error_without_saying_how_still_gives_an_error() {
        let failed = json!({
            "sessionId": "s1",
            "update": { "sessionUpdate": "state_update", "state": "idle", "stopReason": "error" }
        });
        assert_eq!(
            turn_error(&failed),
            Some(UiError {
                code: -32603,
                message: "the turn ended in error".into(),
                data: None,
            })
        );
    }

    #[test]
    fn methods_without_a_type_or_of_type_agent_are_the_agent_s_to_handle() {
        assert!(is_agent_method(&methods(), "key"));
        assert!(is_agent_method(&methods(), "agent"));
        assert!(!is_agent_method(&methods(), "claude-login"));
        assert!(!is_agent_method(&methods(), "nothing"));
    }

    #[test]
    fn a_v2_agent_s_methods_are_read_by_their_ids_and_their_environment_by_name() {
        let v2 = json!([
            {
                "methodId": "login",
                "name": "Log in",
                "type": "terminal",
                "args": ["--login"],
                "env": [{ "name": "MODE", "value": "setup" }],
            },
            { "methodId": "key", "name": "API key", "type": "agent", "_meta": { "x": 1 } },
        ]);
        assert_eq!(
            methods_from_v2(&v2),
            json!([
                {
                    "id": "login",
                    "name": "Log in",
                    "type": "terminal",
                    "args": ["--login"],
                    "env": { "MODE": "setup" },
                },
                { "id": "key", "name": "API key", "type": "agent", "_meta": { "x": 1 } },
            ])
        );
        assert_eq!(methods_from_v2(&Value::Null), json!([]));
    }

    #[test]
    fn a_terminal_method_is_run_with_its_arguments_and_environment() {
        assert_eq!(
            terminal_method(&methods(), "claude-login"),
            Some(TerminalMethod {
                args: vec!["--login".to_string()],
                env: BTreeMap::new(),
            })
        );
        let with_env = json!([
            { "id": "t", "name": "T", "type": "terminal", "env": { "MODE": "setup" } }
        ]);
        assert_eq!(
            terminal_method(&with_env, "t"),
            Some(TerminalMethod {
                args: vec![],
                env: BTreeMap::from([("MODE".to_string(), "setup".to_string())]),
            })
        );
        assert_eq!(terminal_method(&methods(), "key"), None);
    }

    #[test]
    fn a_v2_permission_left_unanswered_is_cancelled() {
        use agent_client_protocol::v2::schema as v2;
        let response: v2::RequestPermissionResponse = answer_or(
            Some(json!("yes")),
            json!({ "outcome": { "outcome": "cancelled" } }),
        );
        assert_eq!(
            serde_json::to_value(response).unwrap(),
            json!({ "outcome": { "outcome": "cancelled" } })
        );
    }

    #[test]
    fn auth_required_is_minus_32000() {
        assert_eq!(UiError::auth_required().code, -32000);
    }

    #[test]
    fn a_session_update_reaches_the_webview_tagged_with_its_type() {
        let message = ToUi::SessionUpdate {
            notification: json!({ "sessionId": "s1" }),
        };
        assert_eq!(
            serde_json::to_value(message).unwrap(),
            json!({ "type": "sessionUpdate", "notification": { "sessionId": "s1" } })
        );
    }

    #[test]
    fn a_permission_request_carries_the_id_it_is_answered_with() {
        let message = ToUi::RequestPermission {
            id: 3,
            request: json!({}),
        };
        assert_eq!(
            serde_json::to_value(message).unwrap(),
            json!({ "type": "requestPermission", "id": 3, "request": {} })
        );
    }

    #[test]
    fn held_prompts_reach_the_webview_with_their_session() {
        let message = ToUi::QueueChanged {
            session_id: "s1".into(),
            prompts: json!([]),
        };
        assert_eq!(
            serde_json::to_value(message).unwrap(),
            json!({ "type": "queueChanged", "sessionId": "s1", "prompts": [] })
        );
    }

    #[test]
    fn what_the_agent_is_doing_reaches_the_webview_with_its_session() {
        let message = ToUi::ActivityChanged {
            session_id: "s1".into(),
            activity: json!({ "type": "thinking", "startedAt": 1 }),
        };
        assert_eq!(
            serde_json::to_value(message).unwrap(),
            json!({
                "type": "activityChanged",
                "sessionId": "s1",
                "activity": { "type": "thinking", "startedAt": 1 },
            })
        );
    }

    #[test]
    fn a_closed_connection_says_why() {
        let message = ToUi::Closed {
            error: Some("gone".into()),
        };
        assert_eq!(
            serde_json::to_value(message).unwrap(),
            json!({ "type": "closed", "error": "gone" })
        );
    }

    #[test]
    fn a_prompt_becomes_session_prompt_for_the_session() {
        let request =
            prompt_request(&session(), json!([{ "type": "text", "text": "hi" }]), None).unwrap();
        assert_eq!(request.session_id, session());
        assert!(matches!(&request.prompt[..], [ContentBlock::Text(t)] if t.text == "hi"));
        assert_eq!(request.meta, None);
    }

    #[test]
    fn a_prompt_s_meta_is_passed_on_for_acp_adapter() {
        let meta = json!({ "idempotencyKey": "k1", "acpAdapter": { "delivery": "next" } });
        let request = prompt_request(&session(), json!([]), Some(meta.clone())).unwrap();
        assert_eq!(serde_json::to_value(request.meta).unwrap(), meta);
    }

    #[test]
    fn a_prompt_that_is_not_content_is_refused_as_invalid_params() {
        let error = prompt_request(&session(), json!("hi"), None).unwrap_err();
        assert_eq!(error.code, -32602);
    }

    #[test]
    fn meta_that_is_not_an_object_is_refused() {
        let error = prompt_request(&session(), json!([]), Some(json!(1))).unwrap_err();
        assert_eq!(error.code, -32602);
    }

    #[test]
    fn a_selected_option_is_passed_on() {
        let response = permission_response(Some(
            json!({ "outcome": { "outcome": "selected", "optionId": "allow" } }),
        ));
        assert_eq!(
            serde_json::to_value(response).unwrap(),
            json!({ "outcome": { "outcome": "selected", "optionId": "allow" } })
        );
    }

    #[test]
    fn a_permission_left_unanswered_or_answered_wrongly_is_cancelled() {
        for answer in [None, Some(json!("yes"))] {
            assert_eq!(
                permission_response(answer).outcome,
                RequestPermissionOutcome::Cancelled
            );
        }
    }

    #[test]
    fn an_accepted_elicitation_is_passed_on() {
        let response = elicitation_response(Some(
            json!({ "action": "accept", "content": { "answer": "a" } }),
        ));
        assert!(matches!(response.action, ElicitationAction::Accept(_)));
    }

    #[test]
    fn an_elicitation_left_unanswered_is_cancelled() {
        assert!(matches!(
            elicitation_response(None).action,
            ElicitationAction::Cancel
        ));
    }

    #[tokio::test]
    async fn an_answer_reaches_the_question_with_its_id() {
        let mut asks = Asks::default();
        let (first, _) = asks.ask();
        let (second, answered) = asks.ask();
        assert_ne!(first, second);
        assert!(asks.answer(second, json!(1)));
        assert_eq!(answered.await.unwrap(), Some(json!(1)));
    }

    #[test]
    fn a_question_is_answered_once() {
        let mut asks = Asks::default();
        let (id, _rx) = asks.ask();
        assert!(asks.answer(id, json!(1)));
        assert!(!asks.answer(id, json!(2)));
    }

    #[test]
    fn a_withdrawn_question_takes_no_answer() {
        let mut asks = Asks::default();
        let (id, _rx) = asks.ask();
        assert!(asks.withdraw(id));
        assert!(!asks.withdraw(id));
        assert!(!asks.answer(id, json!(1)));
    }

    #[tokio::test]
    async fn questions_dropped_unanswered_get_no_answer() {
        let mut asks = Asks::default();
        let (_, answered) = asks.ask();
        asks.drop_all();
        assert_eq!(answered.await.unwrap(), None);
    }

    #[test]
    fn a_sign_in_carries_the_meta_it_was_given_and_none_without() {
        assert_eq!(
            sign_in_params("key", Some(json!({ "api-key": "AIza-secret" }))),
            json!({ "methodId": "key", "_meta": { "api-key": "AIza-secret" } })
        );
        assert_eq!(sign_in_params("key", None), json!({ "methodId": "key" }));
    }

    #[test]
    fn the_agent_s_sign_in_status_reaches_the_page_as_acp_writes_it() {
        let status = agent_client_protocol::v2::schema::AuthStatusUpdateNotification::new(
            agent_client_protocol::v2::schema::AuthState::Unauthenticated,
        );
        assert_eq!(
            serde_json::to_value(ToUi::AuthStatus {
                status: ToUi::json(&status)
            })
            .unwrap(),
            json!({ "type": "authStatus", "status": { "state": "unauthenticated" } })
        );
    }
}
