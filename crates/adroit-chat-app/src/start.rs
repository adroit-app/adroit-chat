//! What the start form asks for, and the agent it starts.

use std::ffi::OsString;
use std::path::PathBuf;

use crate::set_up::Start;
use adroit_chat::AgentSpec;
use serde::{Deserialize, Serialize};

use crate::{cli, folders};

/// What the user chose in the start form.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    /// The `id` of the agent.
    pub agent: String,
    /// The folder; none for the scratch folder.
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    /// A session or thread to continue.
    #[serde(default)]
    pub resume: Option<String>,
    /// Continue a copy of the session `resume` names, leaving it as it is.
    #[serde(default)]
    pub fork: bool,
    /// The first prompt, sent once the session opens.
    #[serde(default)]
    pub prompt: Option<String>,
    /// The images sent with the first prompt.
    #[serde(default)]
    pub images: Vec<Image>,
}

/// An image attached to the first prompt, as ACP's image content carries it.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    /// The image's bytes, in base64.
    pub data: String,
    pub mime_type: String,
}

/// What the session is sent first, once its page connects.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct FirstPrompt {
    pub text: String,
    pub images: Vec<Image>,
}

impl Choice {
    /// The prompt chosen to be sent first: none when neither text nor an image was.
    pub fn first_prompt(&self) -> Option<FirstPrompt> {
        let text = self.prompt.as_deref().unwrap_or_default().trim();
        if text.is_empty() && self.images.is_empty() {
            return None;
        }
        Some(FirstPrompt {
            text: text.to_string(),
            images: self.images.clone(),
        })
    }
}

/// The agent `choice` starts, as `start` sets it up, and where: the folder
/// chosen, else the one `scratch` makes ready; why not, said to the user.
pub fn chosen(
    choice: Choice,
    start: &Start,
    helper: Vec<OsString>,
    scratch: impl FnOnce() -> std::io::Result<PathBuf>,
) -> Result<(AgentSpec, PathBuf), String> {
    let cwd = match choice.cwd.filter(|cwd| !cwd.as_os_str().is_empty()) {
        Some(chosen) => {
            let cwd = folders::expanded(&chosen.to_string_lossy(), dirs::home_dir().as_deref());
            if !cwd.is_absolute() || !cwd.is_dir() {
                return Err(format!("{} is no folder", chosen.display()));
            }
            cwd
        }
        None => scratch().map_err(|error| format!("the scratch folder is not ready: {error}"))?,
    };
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
            cwd: Some(cwd),
            resume: None,
            fork: false,
            prompt: None,
            images: Vec::new(),
        }
    }

    fn no_scratch() -> std::io::Result<PathBuf> {
        Err(std::io::Error::other("no scratch"))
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
        let (agent, cwd) = chosen(chose, &start(), vec!["helper".into()], no_scratch).unwrap();
        assert_eq!(agent.agent, start().agents[0]);
        assert_eq!(agent.resume.as_deref(), Some("s1"));
        assert_eq!(agent.permission_helper, ["helper"]);
        assert_eq!(cwd, dir.path());
    }

    #[test]
    fn a_kind_not_set_up_starts_as_it_runs_by_itself_and_another_name_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (agent, _) = chosen(
            choice("qwen", dir.path().into()),
            &start(),
            Vec::new(),
            no_scratch,
        )
        .unwrap();
        assert_eq!(agent.agent, Agent::by_itself("qwen").unwrap());
        assert_eq!(
            chosen(
                choice("aider", dir.path().into()),
                &start(),
                Vec::new(),
                no_scratch
            )
            .unwrap_err(),
            "no agent aider"
        );
    }

    #[test]
    fn an_empty_session_to_continue_starts_a_new_one() {
        let dir = tempfile::tempdir().unwrap();
        let mut chose = choice("codex", dir.path().into());
        chose.resume = Some("  ".into());
        let (agent, _) = chosen(chose, &Start::default(), Vec::new(), no_scratch).unwrap();
        assert_eq!(agent.resume, None);
    }

    #[test]
    fn a_folder_written_from_the_home_folder_is_taken_there() {
        let Some(home) = dirs::home_dir() else {
            return;
        };
        let (_, cwd) = chosen(
            choice("claude", "~".into()),
            &Start::default(),
            Vec::new(),
            no_scratch,
        )
        .unwrap();
        assert_eq!(cwd, home);
    }

    #[test]
    fn a_folder_that_is_not_there_is_refused() {
        let missing = choice("claude", "/no/such/folder".into());
        assert_eq!(
            chosen(missing, &Start::default(), Vec::new(), no_scratch).unwrap_err(),
            "/no/such/folder is no folder"
        );
        let relative = choice("claude", "relative".into());
        assert!(chosen(relative, &Start::default(), Vec::new(), no_scratch).is_err());
    }

    #[test]
    fn with_no_folder_chosen_the_session_starts_in_the_scratch_folder() {
        let dir = tempfile::tempdir().unwrap();
        let scratch = dir.path().to_path_buf();
        for cwd in [None, Some(PathBuf::new())] {
            let mut chose = choice("claude", PathBuf::new());
            chose.cwd = cwd;
            let (_, started_in) =
                chosen(chose, &Start::default(), Vec::new(), || Ok(scratch.clone())).unwrap();
            assert_eq!(started_in, scratch);
        }
        let mut unready = choice("claude", PathBuf::new());
        unready.cwd = None;
        assert_eq!(
            chosen(unready, &Start::default(), Vec::new(), no_scratch).unwrap_err(),
            "the scratch folder is not ready: no scratch"
        );
    }

    #[test]
    fn the_form_s_choice_is_read_as_the_page_sends_it() {
        let choice: Choice = serde_json::from_value(
            json!({ "agent": "work", "cwd": null, "resume": null, "fork": true, "prompt": "hi" }),
        )
        .unwrap();
        assert_eq!(choice.agent, "work");
        assert!(choice.fork);
        assert_eq!(choice.cwd, None);
        assert_eq!(choice.prompt.as_deref(), Some("hi"));
        assert_eq!(choice.images, []);
    }

    #[test]
    fn the_first_prompt_is_the_text_and_the_images_attached_or_none() {
        let read = |value| {
            serde_json::from_value::<Choice>(value)
                .unwrap()
                .first_prompt()
        };
        let image = json!({ "data": "aGk=", "mimeType": "image/png" });
        assert_eq!(
            serde_json::to_value(read(
                json!({ "agent": "work", "prompt": "what is this?", "images": [image] })
            ))
            .unwrap(),
            json!({ "text": "what is this?", "images": [image] })
        );
        assert_eq!(
            serde_json::to_value(read(
                json!({ "agent": "work", "prompt": null, "images": [image] })
            ))
            .unwrap(),
            json!({ "text": "", "images": [image] })
        );
        assert_eq!(
            read(json!({ "agent": "work", "prompt": " \n", "images": [] })),
            None
        );
        assert_eq!(read(json!({ "agent": "work" })), None);
    }
}
