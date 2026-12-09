//! The agents a user has set up, as the start forms offer them.

use adroit_chat::agent::{Agent, BY_THEMSELVES};

use super::Start;

/// The agents the start forms offer: those set up, or with none set up,
/// each kind that runs by itself and whose command `found` finds.
pub fn offered(start: &Start, found: impl Fn(&str) -> bool) -> Vec<Agent> {
    if !start.agents.is_empty() {
        return start.agents.clone();
    }
    BY_THEMSELVES
        .iter()
        .filter(|(_, command, _)| found(command))
        .filter_map(|(name, ..)| Agent::by_itself(name))
        .collect()
}

/// The agent `name` names: the one set up with that id, or else the kind
/// it names, as it runs by itself.
pub fn named(start: &Start, name: impl AsRef<str>) -> Option<Agent> {
    let name = name.as_ref();
    start
        .agents
        .iter()
        .find(|agent| agent.id == name)
        .cloned()
        .or_else(|| Agent::by_itself(name))
}

/// The agent to run when none is named: `defaultAgent`, or the first one
/// offered.
pub fn default_agent(start: &Start, found: impl Fn(&str) -> bool) -> Option<Agent> {
    start
        .default_agent
        .as_deref()
        .and_then(|id| named(start, id))
        .or_else(|| offered(start, found).into_iter().next())
}

/// Whether `command` is a program on `path`, the `PATH` as the environment
/// holds it.
pub fn on_path(command: impl AsRef<str>, path: Option<&std::ffi::OsStr>) -> bool {
    found(std::path::Path::new(command.as_ref()), path).is_some()
}

/// Where the program `program` is: itself, when it names a folder it is in,
/// or else the first of `path`'s folders that holds it as a program.
pub fn found(
    program: impl AsRef<std::path::Path>,
    path: Option<&std::ffi::OsStr>,
) -> Option<std::path::PathBuf> {
    let program = program.as_ref();
    if program.components().count() > 1 {
        return runnable(program).then(|| program.to_path_buf());
    }
    let command = program.to_string_lossy();
    std::env::split_paths(path?).find_map(|dir| {
        let candidates = if cfg!(windows) {
            vec![
                dir.join(format!("{command}.exe")),
                dir.join(format!("{command}.cmd")),
            ]
        } else {
            vec![dir.join(&*command)]
        };
        candidates.into_iter().find(|candidate| runnable(candidate))
    })
}

#[cfg(unix)]
fn runnable(path: &std::path::Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata()
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn runnable(path: &std::path::Path) -> bool {
    path.is_file()
}

#[cfg(test)]
mod tests {
    use super::*;
    use adroit_chat::agent::Kind;
    use pretty_assertions::assert_eq;

    fn start(agents: serde_json::Value) -> Start {
        serde_json::from_value(serde_json::json!({ "agents": agents })).unwrap()
    }

    fn ids(agents: &[Agent]) -> Vec<&str> {
        agents.iter().map(|a| a.id.as_str()).collect()
    }

    #[test]
    fn with_none_set_up_each_kind_that_runs_by_itself_and_is_found_is_offered() {
        let offered = offered(&Start::default(), |command| command != "goose");
        assert_eq!(
            ids(&offered),
            [
                "claude",
                "codex",
                "gemini",
                "qwen",
                "opencode",
                "antigravity"
            ]
        );
        assert_eq!(offered[0].kind, Kind::Claude { config_dir: None });
    }

    #[test]
    fn with_agents_set_up_only_they_are_offered_in_their_order() {
        let start = start(serde_json::json!([
            { "id": "pi", "kind": "pi", "model": "m" },
            { "id": "work", "kind": "claude" }
        ]));
        assert_eq!(ids(&offered(&start, |_| true)), ["pi", "work"]);
    }

    #[test]
    fn an_agent_is_named_by_its_name_or_else_by_its_kind() {
        let start = start(serde_json::json!([
            { "id": "a", "kind": "codex", "name": "Codex (work)" },
            { "id": "b", "kind": "acp", "command": ["my-agent", "--acp"] }
        ]));
        assert_eq!(start.agents[0].label(), "Codex (work)");
        assert_eq!(start.agents[1].label(), "ACP agent");
    }

    #[test]
    fn a_name_is_the_id_of_an_agent_set_up_before_a_kind() {
        let start =
            start(serde_json::json!([{ "id": "claude", "kind": "claude", "configDir": "/c" }]));
        assert_eq!(
            named(&start, "claude").unwrap().kind,
            Kind::Claude {
                config_dir: Some("/c".into())
            }
        );
        assert_eq!(
            named(&start, "codex").unwrap().kind,
            Kind::Codex { home: None }
        );
        assert_eq!(named(&start, "pi"), None);
        assert_eq!(named(&start, "aider"), None);
    }

    #[test]
    fn the_default_agent_is_the_one_named_or_else_the_first_offered() {
        let mut start = start(serde_json::json!([
            { "id": "a", "kind": "goose" },
            { "id": "b", "kind": "opencode" }
        ]));
        assert_eq!(default_agent(&start, |_| true).unwrap().id, "a");
        start.default_agent = Some("b".into());
        assert_eq!(default_agent(&start, |_| true).unwrap().id, "b");
        let nothing = Start::default();
        assert_eq!(default_agent(&nothing, |_| false), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_command_is_on_the_path_when_one_of_its_folders_holds_it_as_a_program() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("agent");
        std::fs::write(&program, "").unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::write(dir.path().join("plain"), "").unwrap();
        let path = std::env::join_paths(["/no/such/dir".as_ref(), dir.path()]).unwrap();
        assert!(on_path("agent", Some(&path)));
        assert!(!on_path("plain", Some(&path)));
        assert!(!on_path("missing", Some(&path)));
        assert!(!on_path("agent", None));
    }

    #[cfg(unix)]
    #[test]
    fn a_program_is_found_where_it_is_on_the_path_or_where_its_own_path_says() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("agent");
        std::fs::write(&program, "").unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = std::env::join_paths([dir.path()]).unwrap();
        assert_eq!(found("agent", Some(&path)), Some(program.clone()));
        assert_eq!(found(&program, None), Some(program.clone()));
        assert_eq!(found(dir.path().join("missing"), Some(&path)), None);
        assert_eq!(found("missing", Some(&path)), None);
    }
}
