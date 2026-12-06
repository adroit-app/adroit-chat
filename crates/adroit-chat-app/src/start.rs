//! What the start form asks for, and the agent it starts.

use std::ffi::OsString;
use std::path::PathBuf;

use adroit_chat::AgentSpec;
use serde::Deserialize;
use serde_json::Value;

use crate::cli;

/// What the user chose in the start form.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    /// The agent's name on the command line, or `acp`.
    pub agent: String,
    pub cwd: PathBuf,
    /// A session or thread to continue.
    #[serde(default)]
    pub resume: Option<String>,
    /// The command of an ACP agent, its words split on spaces.
    #[serde(default)]
    pub command: Option<String>,
}

/// The agent `choice` starts and where, with what the form leaves out from
/// `settings` as the command line takes it; why not, said to the user.
pub fn chosen(
    choice: Choice,
    settings: &Value,
    helper: Vec<OsString>,
) -> Result<(AgentSpec, PathBuf), String> {
    if !choice.cwd.is_absolute() || !choice.cwd.is_dir() {
        return Err(format!("{} is no folder", choice.cwd.display()));
    }
    let resume = choice.resume.filter(|resume| !resume.trim().is_empty());
    let agent = match choice.agent.as_str() {
        "acp" => {
            let command = choice.command.unwrap_or_default();
            let mut words = command.split_whitespace().map(str::to_string);
            let program = words
                .next()
                .ok_or("an ACP agent needs the command that starts it")?;
            AgentSpec::Acp {
                program,
                args: words.collect(),
            }
        }
        other => cli::named(other, settings, resume, helper).ok_or(format!("no agent {other}"))?,
    };
    Ok((agent, choice.cwd))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn choice(agent: &str, cwd: PathBuf) -> Choice {
        Choice {
            agent: agent.into(),
            cwd,
            resume: None,
            command: None,
        }
    }

    #[test]
    fn claude_starts_in_the_chosen_folder_as_the_settings_say_it_runs() {
        let dir = tempfile::tempdir().unwrap();
        let settings = serde_json::json!({ "claude": { "model": "opus" } });
        let mut chose = choice("claude", dir.path().into());
        chose.resume = Some("s1".into());
        assert_eq!(
            chosen(chose, &settings, vec!["helper".into()]).unwrap(),
            (
                AgentSpec::Claude {
                    model: Some("opus".into()),
                    permission_mode: None,
                    resume: Some("s1".into()),
                    permission_helper: vec!["helper".into()],
                },
                dir.path().into()
            )
        );
    }

    #[test]
    fn an_empty_session_to_continue_starts_a_new_one() {
        let dir = tempfile::tempdir().unwrap();
        let mut chose = choice("codex", dir.path().into());
        chose.resume = Some("  ".into());
        let (agent, _) = chosen(chose, &Value::Null, Vec::new()).unwrap();
        assert_eq!(
            agent,
            AgentSpec::Codex {
                model: None,
                resume: None
            }
        );
    }

    #[test]
    fn an_agent_acp_adapter_runs_starts_by_its_name_continuing_the_session_chosen() {
        let dir = tempfile::tempdir().unwrap();
        let mut chose = choice("qwen", dir.path().into());
        chose.resume = Some("s1".into());
        let (agent, _) = chosen(chose, &Value::Null, Vec::new()).unwrap();
        assert_eq!(
            agent,
            AgentSpec::Qwen {
                model: None,
                resume: Some("s1".into())
            }
        );
        assert_eq!(
            chosen(choice("aider", dir.path().into()), &Value::Null, Vec::new()).unwrap_err(),
            "no agent aider"
        );
    }

    #[test]
    fn an_acp_agent_is_its_command_split_into_words() {
        let dir = tempfile::tempdir().unwrap();
        let mut chose = choice("acp", dir.path().into());
        chose.command = Some(" gemini  --experimental-acp ".into());
        let (agent, _) = chosen(chose, &Value::Null, Vec::new()).unwrap();
        assert_eq!(
            agent,
            AgentSpec::Acp {
                program: "gemini".into(),
                args: vec!["--experimental-acp".into()]
            }
        );
        let without = choice("acp", dir.path().into());
        assert!(chosen(without, &Value::Null, Vec::new()).is_err());
    }

    #[test]
    fn a_folder_that_is_not_there_is_refused() {
        let missing = choice("claude", "/no/such/folder".into());
        assert_eq!(
            chosen(missing, &Value::Null, Vec::new()).unwrap_err(),
            "/no/such/folder is no folder"
        );
        assert!(
            chosen(
                choice("claude", "relative".into()),
                &Value::Null,
                Vec::new()
            )
            .is_err()
        );
    }
}
