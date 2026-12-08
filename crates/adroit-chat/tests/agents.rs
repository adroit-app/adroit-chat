//! The agents acp-adapter runs, started as the window starts them, up to the
//! point a session opens or asks for a sign-in. They need the agents'
//! programs on `PATH` (`nix develop .#agents`) and are run by hand:
//! `cargo test -p adroit-chat --test agents -- --ignored --nocapture`.
//! Nothing here signs an agent in. OpenCode serves itself on a local port,
//! so on a workstation run them in a VM.

use std::time::Duration;

use adroit_chat::{Agent, AgentSpec, Kind};

const STARTING: Duration = Duration::from_secs(60);

fn agents() -> Vec<AgentSpec> {
    let pi = Agent {
        id: "pi".into(),
        kind: Kind::Pi {
            model: String::new(),
        },
        ..Agent::by_itself("goose").expect("goose runs by itself")
    };
    ["gemini", "opencode", "goose", "qwen", "antigravity"]
        .into_iter()
        .filter_map(Agent::by_itself)
        .chain([pi])
        .map(AgentSpec::new)
        .collect()
}

#[tokio::test]
#[ignore = "runs the agents' own programs"]
async fn each_agent_opens_a_session_or_says_how_to_sign_in() {
    let dir = tempfile::tempdir().unwrap();
    let mut failed = Vec::new();
    for agent in agents() {
        let label = agent.label();
        let listed = tokio::time::timeout(STARTING, agent.sessions(dir.path())).await;
        println!("{label}: sessions {listed:?}");
        let chat = agent.start(dir.path().into()).unwrap();
        match tokio::time::timeout(STARTING, chat.info()).await {
            Ok(Ok(info)) => {
                let methods: Vec<_> = info
                    .auth_methods
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|m| {
                        let command = chat.terminal_command(m["id"].as_str().unwrap_or_default());
                        format!("{} ({}) {command:?}", m["id"], m["type"])
                    })
                    .collect();
                let options: Vec<_> = info
                    .config_options
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|o| o["id"].to_string())
                    .collect();
                println!(
                    "{label}: agent {} protocol {} extensions {} sign-in required {} methods {methods:?} config options {options:?}",
                    info.agent, info.protocol, info.extensions, info.sign_in_required,
                );
                if !info.sign_in_required {
                    let _ = chat.close().await;
                }
            }
            Ok(Err(error)) => {
                println!("{label}: refused {error:?}");
                failed.push(label);
            }
            Err(_) => {
                println!("{label}: did not answer in {STARTING:?}");
                failed.push(label);
            }
        }
    }
    assert!(failed.is_empty(), "{failed:?}");
}
