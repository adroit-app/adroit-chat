//! `agents.toml`: read, checked against its schema, and written back over
//! what a person wrote.

use std::path::Path;

use adroit_chat::agent::Agent;
use serde::Serialize;
use serde_json::{Value, json};

use crate::files;

/// The JSON Schema of `agents.toml`, which the file names on its first line.
pub const SCHEMA: &str = include_str!("../../agents.schema.json");

/// Where editors find [`SCHEMA`].
pub const SCHEMA_URL: &str = "https://raw.githubusercontent.com/adroit-app/adroit-chat/main/crates/adroit-chat-app/agents.schema.json";

/// A value in the file that does not hold: where (a JSON Pointer, "" for
/// the whole file) and what is wrong with it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Problem {
    pub path: String,
    pub message: String,
}

/// The file as it is written and as it applies.
#[derive(Clone, Debug, PartialEq)]
pub struct Loaded {
    /// The file as it is written; empty without one.
    pub file: Value,
    /// The agents set up, without those that have problems.
    pub agents: Vec<Agent>,
    pub problems: Vec<Problem>,
    /// The file could be read as TOML at all; one that could not is never
    /// written over.
    pub readable: bool,
}

/// What does not hold in `file`: against [`SCHEMA`], what the app cannot
/// read as an agent, and two agents with one id.
pub fn check(file: &Value) -> Vec<Problem> {
    let schema: Value = serde_json::from_str(SCHEMA).expect("the schema is JSON");
    let validator = jsonschema::validator_for(&schema).expect("the schema is valid");
    let mut problems: Vec<Problem> = validator
        .iter_errors(file)
        .map(|error| Problem {
            path: error.instance_path().to_string(),
            message: error.to_string(),
        })
        .collect();
    let agents = || file["agents"].as_array().into_iter().flatten().enumerate();
    let unread: Vec<Problem> = agents()
        .filter_map(|(index, agent)| {
            let path = format!("/agents/{index}");
            serde_json::from_value::<Agent>(agent.clone())
                .err()
                .map(|error| Problem {
                    path,
                    message: error.to_string(),
                })
        })
        .filter(|unread| {
            !problems.iter().any(|known| {
                known.path == unread.path || known.path.starts_with(&format!("{}/", unread.path))
            })
        })
        .collect();
    problems.extend(unread);
    let mut taken = std::collections::HashSet::new();
    for (index, agent) in agents() {
        if let Some(id) = agent["id"].as_str()
            && !taken.insert(id)
        {
            problems.push(Problem {
                path: format!("/agents/{index}/id"),
                message: format!("another agent is already set up as {id}"),
            });
        }
    }
    problems
}

/// The agents in `file` that no problem is in.
fn applied(file: &Value, problems: &[Problem]) -> Vec<Agent> {
    let left_out: std::collections::HashSet<usize> = problems
        .iter()
        .filter_map(|problem| {
            let mut parts = problem.path.trim_start_matches('/').split('/');
            match (parts.next(), parts.next()) {
                (Some("agents"), Some(index)) => index.parse().ok(),
                _ => None,
            }
        })
        .collect();
    let whole = problems
        .iter()
        .any(|problem| problem.path.is_empty() || problem.path == "/agents");
    if whole {
        return Vec::new();
    }
    file["agents"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(index, _)| !left_out.contains(index))
        .filter_map(|(_, agent)| serde_json::from_value(agent.clone()).ok())
        .collect()
}

/// The file at `path`, checked. No file is an empty one.
pub fn load(path: &Path) -> Loaded {
    let unreadable = |message: String| Loaded {
        file: json!({}),
        agents: Vec::new(),
        problems: vec![Problem {
            path: String::new(),
            message,
        }],
        readable: false,
    };
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Loaded {
                file: json!({}),
                agents: Vec::new(),
                problems: Vec::new(),
                readable: true,
            };
        }
        Err(error) => return unreadable(error.to_string()),
    };
    let file = match files::parse(&text) {
        Ok(file) => file,
        Err(message) => return unreadable(message),
    };
    let problems = check(&file);
    Loaded {
        agents: applied(&file, &problems),
        file,
        problems,
        readable: true,
    }
}

/// Makes `change` to the file at `path` as it is now and writes it back
/// when it then holds, keeping what a person wrote that the change leaves
/// alone; the problems, and nothing written, when it does not or when the
/// file there could not be read.
pub fn update(path: &Path, change: impl FnOnce(&mut Value)) -> Result<Loaded, Vec<Problem>> {
    let there = load(path);
    if !there.readable {
        return Err(there.problems);
    }
    let mut file = there.file;
    change(&mut file);
    let problems = check(&file);
    if !problems.is_empty() {
        return Err(problems);
    }
    let whole = |message: String| {
        vec![Problem {
            path: String::new(),
            message,
        }]
    };
    let text = std::fs::read_to_string(path).ok();
    let written = files::written(text.as_deref(), &file, SCHEMA_URL).map_err(whole)?;
    files::write(path, &written).map_err(|error| whole(error.to_string()))?;
    Ok(load(path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use adroit_chat::agent::Kind;
    use pretty_assertions::assert_eq;

    fn written(text: &str) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agents.toml");
        std::fs::write(&path, text).unwrap();
        (dir, path)
    }

    fn ids(agents: &[Agent]) -> Vec<&str> {
        agents.iter().map(|a| a.id.as_str()).collect()
    }

    #[test]
    fn antigravity_is_loaded_from_the_shared_agents_file() {
        let (_dir, path) = written("[[agents]]\nid = \"work\"\nkind = \"antigravity\"\n");
        let loaded = load(&path);
        assert!(loaded.problems.is_empty());
        assert_eq!(loaded.agents[0].kind, Kind::Antigravity);
    }

    #[test]
    fn no_file_sets_nothing_up() {
        let dir = tempfile::tempdir().unwrap();
        let loaded = load(&dir.path().join("agents.toml"));
        assert_eq!(loaded.agents, []);
        assert_eq!(loaded.problems, []);
        assert!(loaded.readable);
    }

    #[test]
    fn an_agent_set_up_is_read_with_its_kind_and_values() {
        let (_dir, path) = written(
            r#"
[[agents]]
id = "claude-work"
name = "Claude (work)"
kind = "claude"
configDir = "~/.claude-work"
env = { A = "1" }

[agents.defaults]
model = "opus"
mode = "plan"
"#,
        );
        let loaded = load(&path);
        assert_eq!(loaded.problems, []);
        let agent = &loaded.agents[0];
        assert_eq!(agent.id, "claude-work");
        assert_eq!(agent.name.as_deref(), Some("Claude (work)"));
        assert_eq!(
            agent.kind,
            Kind::Claude {
                config_dir: Some("~/.claude-work".into())
            }
        );
        assert_eq!(agent.env["A"], "1");
        assert_eq!(agent.defaults["mode"], "plan");
    }

    #[test]
    fn pi_without_a_model_and_acp_without_a_command_do_not_hold() {
        let problems = check(&json!({ "agents": [
            { "id": "pi", "kind": "pi" },
            { "id": "acp", "kind": "acp" },
            { "id": "ok", "kind": "pi", "model": "openai/gpt-5.5" }
        ] }));
        let mut paths: Vec<_> = problems.iter().map(|p| p.path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, ["/agents/0", "/agents/1"]);
    }

    #[test]
    fn an_agent_that_does_not_hold_is_left_out_and_the_others_apply() {
        let (_dir, path) = written(
            "[[agents]]\nid = \"a\"\nkind = \"claude\"\n\n[[agents]]\nid = \"b\"\nkind = \"aider\"\n\n[[agents]]\nid = \"c\"\nkind = \"codex\"\nhome = \"~/.codex-2\"\n",
        );
        let loaded = load(&path);
        assert_eq!(ids(&loaded.agents), ["a", "c"]);
        assert_eq!(loaded.problems.len(), 1, "{:?}", loaded.problems);
        assert_eq!(loaded.problems[0].path, "/agents/1/kind");
    }

    #[test]
    fn a_second_agent_with_an_id_already_taken_is_a_problem() {
        let problems = check(&json!({ "agents": [
            { "id": "a", "kind": "claude" },
            { "id": "a", "kind": "codex" }
        ] }));
        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].path, "/agents/1/id");
    }

    #[test]
    fn keys_the_schema_does_not_know_are_kept_and_ignored() {
        let file =
            json!({ "somethingElse": 1, "agents": [{ "id": "a", "kind": "goose", "x": true }] });
        assert_eq!(check(&file), []);
    }

    #[test]
    fn a_file_that_is_not_toml_applies_nothing_and_is_not_written_over() {
        let (_dir, path) = written("agents = ");
        let loaded = load(&path);
        assert!(!loaded.readable);
        assert_eq!(loaded.problems.len(), 1);
        assert!(update(&path, |file| file["agents"] = json!([])).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "agents = ");
    }

    #[test]
    fn a_saved_file_names_its_schema_on_its_first_line_and_is_read_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("agents.toml");
        let loaded = update(&path, |file| {
            file["agents"] = json!([{ "id": "g", "kind": "goose" }]);
        })
        .unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(
            text.starts_with(&format!("#:schema {SCHEMA_URL}\n")),
            "{text}"
        );
        assert_eq!(loaded.agents[0].kind, Kind::Goose);
    }

    #[test]
    fn a_file_with_problems_is_not_saved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agents.toml");
        let problems = update(&path, |file| {
            file["agents"] = json!([{ "id": "p", "kind": "pi" }]);
        })
        .unwrap_err();
        assert_eq!(problems[0].path, "/agents/0");
        assert!(!path.exists());
    }

    #[test]
    fn a_change_is_made_to_the_file_as_it_is_now_keeping_what_a_person_wrote() {
        let (_dir, path) = written("[[agents]]\nid = \"a\"\nkind = \"goose\"\n");
        let seen = load(&path);
        std::fs::write(
            &path,
            "# Mine.\nother = 1\n\n[[agents]]\n# The first.\nid = \"a\"\nkind = \"goose\"\n\n[[agents]]\nid = \"b\"\nkind = \"codex\"\n",
        )
        .unwrap();
        let loaded = update(&path, |file| {
            file["agents"]
                .as_array_mut()
                .unwrap()
                .push(json!({ "id": "c", "kind": "gemini" }));
        })
        .unwrap();
        assert_eq!(ids(&seen.agents), ["a"]);
        assert_eq!(ids(&loaded.agents), ["a", "b", "c"]);
        assert_eq!(loaded.file["other"], 1);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("# Mine.\nother = 1\n"), "{text}");
        assert!(text.contains("# The first.\nid = \"a\""), "{text}");
    }

    #[test]
    fn the_agents_left_out_are_the_ones_with_problems_however_many_there_are() {
        let agents: Vec<Value> = (0..12)
            .map(|n| match n {
                2 | 10 => json!({ "id": format!("a{n}"), "kind": "pi" }),
                _ => json!({ "id": format!("a{n}"), "kind": "goose" }),
            })
            .collect();
        let file = json!({ "agents": agents });
        let kept: Vec<String> = applied(&file, &check(&file))
            .into_iter()
            .map(|a| a.id)
            .collect();
        let expected: Vec<String> = (0..12)
            .filter(|n| *n != 2 && *n != 10)
            .map(|n| format!("a{n}"))
            .collect();
        assert_eq!(kept, expected);
    }
}
