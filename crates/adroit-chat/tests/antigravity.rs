//! Native ACP startup, listing and login through a stand-in for Antigravity.
#![cfg(unix)]
use adroit_chat::{AgentSpec, run_antigravity_login};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::time::Duration;

fn spec(log: &Path) -> AgentSpec {
    let program = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/antigravity/fake-agy");
    AgentSpec::new(
        serde_json::from_value(json!({
            "id": "work", "kind": "antigravity", "program": program,
            "args": ["--sandbox"], "env": { "ACCOUNT": "work", "FAKE_LOG": log }
        }))
        .unwrap(),
    )
}

#[tokio::test]
async fn antigravity_lists_and_opens_sessions_through_the_shared_v2_adapter() {
    let dir = tempfile::tempdir().unwrap();
    let log = dir.path().join("starts");
    let agent = spec(&log);
    let listed = agent.session_list(dir.path()).await.unwrap();
    assert!(listed.forks);
    assert_eq!(listed.sessions[0].id, "saved");
    assert_eq!(
        agent.session_folders().await.unwrap()[0].cwd,
        PathBuf::from("/work")
    );
    for opening in ["new", "load", "fork"] {
        let mut agent = spec(&log);
        if opening != "new" {
            agent.resume = Some("saved".into());
        }
        let chat = if opening == "fork" {
            agent.fork(dir.path().into())
        } else {
            agent.start(dir.path().into())
        }
        .unwrap();
        let info = tokio::time::timeout(Duration::from_secs(10), chat.info())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(info.protocol, 2);
        assert!(info.extensions);
        assert!(info.images);
        assert!(!info.sign_in_required);
        let command = chat.terminal_command("terminal-login").unwrap();
        assert!(command.contains("--acp-antigravity-login"));
        assert!(command.contains("--agent=work"));
        assert!(!command.contains("ACCOUNT="));
        chat.close().await.unwrap();
    }
    let seen = std::fs::read_to_string(log).unwrap();
    for method in [
        "session/list",
        "session/new",
        "session/load",
        "session/fork",
    ] {
        assert!(seen.contains(method), "missing {method}: {seen}");
    }
    assert!(
        seen.lines()
            .filter(|line| line.starts_with("acp"))
            .all(|line| line == "acp --sandbox\twork")
    );
}

#[test]
fn antigravity_terminal_login_uses_the_configured_program_arguments_and_environment() {
    let dir = tempfile::tempdir().unwrap();
    let log = dir.path().join("starts");
    let agent = spec(&log).agent;
    let args = ["app", "--acp-antigravity-login", "--agent=work", "--login"].map(Into::into);
    assert_eq!(
        run_antigravity_login(&args, |_| Some(agent.clone())).unwrap(),
        Some(0)
    );
    assert_eq!(
        std::fs::read_to_string(log).unwrap(),
        "acp --sandbox --login\twork\n"
    );
}
