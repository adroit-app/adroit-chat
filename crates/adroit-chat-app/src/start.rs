//! What the start form asks for, and the agent it starts.

use std::ffi::OsString;
use std::path::PathBuf;

use crate::set_up::Start;
use adroit_chat::AgentSpec;
use serde::Deserialize;

use crate::{cli, folders};

/// What the user chose in the start form.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    /// The `id` of the agent.
    pub agent: String,
    pub cwd: PathBuf,
    /// A session or thread to continue.
    #[serde(default)]
    pub resume: Option<String>,
    /// Continue a copy of the session `resume` names, leaving it as it is.
    #[serde(default)]
    pub fork: bool,
}

/// The agent `choice` starts, as `start` sets it up, and where; why not,
/// said to the user.
pub fn chosen(
    choice: Choice,
    start: &Start,
    helper: Vec<OsString>,
) -> Result<(AgentSpec, PathBuf), String> {
    let cwd = folders::expanded(&choice.cwd.to_string_lossy(), dirs::home_dir().as_deref());
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err(format!("{} is no folder", choice.cwd.display()));
    }
    let resume = choice.resume.filter(|resume| !resume.trim().is_empty());
    let agent = cli::spec_of(start, &choice.agent, resume, helper)
        .ok_or(format!("no agent {}", choice.agent))?;
    Ok((agent, cwd))
}

#[cfg(test)]
mod tests {
    use super::*;
    use adroit_chat::agent::Agent;
    use pretty_assertions::assert_eq;
    use serde_json::json;

    fn choice(agent: &str, cwd: PathBuf) -> Choice {
        Choice {
            agent: agent.into(),
            cwd,
            resume: None,
            fork: false,
        }
    }

    fn start() -> Start {
        serde_json::from_value(json!({ "agents": [
            { "id": "work", "kind": "claude", "configDir": "/c", "defaults": { "model": "opus" } }
        ] }))
        .unwrap()
    }

    #[test]
    fn the_agent_chosen_starts_in_the_chosen_folder_as_it_is_set_up() {
        let dir = tempfile::tempdir().unwrap();
        let mut chose = choice("work", dir.path().into());
        chose.resume = Some("s1".into());
        let (agent, cwd) = chosen(chose, &start(), vec!["helper".into()]).unwrap();
        assert_eq!(agent.agent, start().agents[0]);
        assert_eq!(agent.resume.as_deref(), Some("s1"));
        assert_eq!(agent.permission_helper, ["helper"]);
        assert_eq!(cwd, dir.path());
    }

    #[test]
    fn a_kind_not_set_up_starts_as_it_runs_by_itself_and_another_name_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (agent, _) = chosen(choice("qwen", dir.path().into()), &start(), Vec::new()).unwrap();
        assert_eq!(agent.agent, Agent::by_itself("qwen").unwrap());
        assert_eq!(
            chosen(choice("aider", dir.path().into()), &start(), Vec::new()).unwrap_err(),
            "no agent aider"
        );
    }

    #[test]
    fn an_empty_session_to_continue_starts_a_new_one() {
        let dir = tempfile::tempdir().unwrap();
        let mut chose = choice("codex", dir.path().into());
        chose.resume = Some("  ".into());
        let (agent, _) = chosen(chose, &Start::default(), Vec::new()).unwrap();
        assert_eq!(agent.resume, None);
    }

    #[test]
    fn a_folder_written_from_the_home_folder_is_taken_there() {
        let Some(home) = dirs::home_dir() else {
            return;
        };
        let (_, cwd) = chosen(choice("claude", "~".into()), &Start::default(), Vec::new()).unwrap();
        assert_eq!(cwd, home);
    }

    #[test]
    fn a_folder_that_is_not_there_is_refused() {
        let missing = choice("claude", "/no/such/folder".into());
        assert_eq!(
            chosen(missing, &Start::default(), Vec::new()).unwrap_err(),
            "/no/such/folder is no folder"
        );
        let relative = choice("claude", "relative".into());
        assert!(chosen(relative, &Start::default(), Vec::new()).is_err());
    }

    #[test]
    fn the_form_s_choice_is_read_as_the_page_sends_it() {
        let choice: Choice = serde_json::from_value(
            json!({ "agent": "work", "cwd": "/w", "resume": null, "command": null, "fork": true }),
        )
        .unwrap();
        assert_eq!(choice.agent, "work");
        assert!(choice.fork);
    }
}
