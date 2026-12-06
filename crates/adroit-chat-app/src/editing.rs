//! What the Agents section of Preferences asks the host about an agent it
//! edits, which may be a draft not yet in `agents.toml`.

use std::ffi::OsStr;
use std::path::Path;

use adroit_chat::Agent;
use serde_json::{Value, json};

use crate::set_up::agents;

/// The agent the page describes, as `agents.toml` would set it up. A draft
/// may still lack a value its kind needs, which says nothing of what it
/// runs, so such a value is taken as empty.
pub fn agent_of(described: &Value) -> Option<Agent> {
    let mut agent = described.as_object()?.clone();
    let kind = agent.get("kind")?.as_str()?.to_string();
    agent.entry("id").or_insert_with(|| kind.clone().into());
    match kind.as_str() {
        "pi" => {
            agent.entry("model").or_insert_with(|| "".into());
        }
        "acp" => {
            agent.entry("command").or_insert_with(|| json!([]));
        }
        _ => {}
    }
    serde_json::from_value(Value::Object(agent)).ok()
}

/// For each agent the page describes, the program it runs and where that
/// program is, `path` being the `PATH`: `{ program, path }`, `path` `null`
/// when it is not found, and both when the agent says no program.
pub fn found_programs(described: &[Value], path: Option<&OsStr>, home: Option<&Path>) -> Value {
    described
        .iter()
        .map(|described| {
            let program = agent_of(described).and_then(|agent| agent.program_in(home));
            let at = program
                .as_deref()
                .and_then(|program| agents::found(program, path));
            json!({ "program": program, "path": at })
        })
        .collect()
}

/// Where the program each agent the page describes runs is on the `PATH`.
#[tauri::command]
pub fn find_programs(agents: Vec<Value>) -> Value {
    let path = std::env::var_os("PATH");
    found_programs(&agents, path.as_deref(), dirs::home_dir().as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use std::path::PathBuf;

    fn program_of(described: Value) -> Option<PathBuf> {
        agent_of(&described)?.program_in(Some(Path::new("/home/me")))
    }

    #[test]
    fn a_draft_runs_its_kind_s_program_even_before_it_has_every_value() {
        assert_eq!(program_of(json!({ "kind": "pi" })), Some("pi".into()));
        assert_eq!(
            program_of(json!({ "kind": "claude" })),
            Some("claude".into())
        );
        assert_eq!(program_of(json!({ "kind": "acp" })), None);
        assert_eq!(program_of(json!({ "kind": "aider" })), None);
        assert_eq!(program_of(json!("claude")), None);
    }

    #[test]
    fn the_program_an_agent_sets_or_its_command_names_is_the_one_it_runs() {
        assert_eq!(
            program_of(json!({ "id": "c", "kind": "codex", "program": "~/bin/codex" })),
            Some("/home/me/bin/codex".into())
        );
        assert_eq!(
            program_of(json!({ "kind": "acp", "command": ["zed-agent", "--acp"] })),
            Some("zed-agent".into())
        );
    }

    #[cfg(unix)]
    #[test]
    fn each_agent_s_program_is_said_found_where_it_is_or_not_found() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let claude = dir.path().join("claude");
        std::fs::write(&claude, "").unwrap();
        std::fs::set_permissions(&claude, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = std::env::join_paths([dir.path()]).unwrap();
        let found = found_programs(
            &[
                json!({ "kind": "claude" }),
                json!({ "kind": "goose" }),
                json!({ "kind": "acp" }),
            ],
            Some(&path),
            None,
        );
        assert_eq!(
            found,
            json!([
                { "program": "claude", "path": claude },
                { "program": "goose", "path": null },
                { "program": null, "path": null },
            ])
        );
    }
}
