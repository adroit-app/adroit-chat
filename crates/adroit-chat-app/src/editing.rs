//! What the Agents section of Preferences asks the host about an agent it
//! edits, which may be a draft not yet in `agents.toml`.

use std::ffi::OsStr;
use std::path::Path;

use adroit_chat::{Agent, AgentSpec, SignIn};
use serde_json::{Value, json};
use tauri::{AppHandle, Runtime};

use crate::cli::Defaults;
use crate::set_up::agents;
use crate::set_up::recent::Recent;
use crate::{shared, windows};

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

/// Whether the agent the page describes is signed in, in its own account:
/// `null` for a kind whose sign-in this cannot read.
#[tauri::command]
pub async fn agent_sign_in_state(agent: Value) -> Option<SignIn> {
    AgentSpec::new(agent_of(&agent)?).sign_in().await
}

/// Opens a terminal running the sign-in of the agent `id` added in
/// `agents.toml`, in its own account; refused with why, and the command to
/// run, when no terminal could be opened.
#[tauri::command]
pub fn agent_sign_in(id: String) -> Result<(), String> {
    let home = dirs::home_dir().unwrap_or_default();
    sign_in(
        &id,
        &shared::start().agents,
        &home,
        adroit_chat::terminal::open,
    )
}

/// Has `open` run, in a terminal in `cwd`, the sign-in of the agent `id`
/// among those set up: this program started again for it by its id, which
/// reads `agents.toml` itself.
fn sign_in(
    id: &str,
    set_up: &[Agent],
    cwd: &Path,
    open: impl FnOnce(&str, &Path) -> std::io::Result<bool>,
) -> Result<(), String> {
    let agent = set_up
        .iter()
        .find(|agent| agent.id == id)
        .cloned()
        .ok_or_else(|| format!("no agent {id} is added; add it to sign it in"))?;
    let label = agent.label();
    let line = AgentSpec::new(agent)
        .terminal_sign_in()
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("{label} does not sign in from a terminal"))?;
    match open(&line, cwd) {
        Ok(true) => Ok(()),
        Ok(false) => Err(format!(
            "No terminal could be opened; run this in one: {line}"
        )),
        Err(error) => Err(format!(
            "A terminal could not be opened ({error}); run this in one: {line}"
        )),
    }
}

/// What the start form opened for a session with the agent `agent` (its
/// id) starts with: that agent, in the folder sessions last started in.
fn start_form_for(agent: String, recent: &[Recent]) -> Defaults {
    Defaults {
        agent: Some(agent),
        cwd: recent.first().map(|folder| folder.cwd.clone()),
        resume: None,
        pick: false,
    }
}

/// Opens a window with the start form, the agent `agent` (its id) chosen,
/// for Preferences' Start a session.
///
/// Async, as a window made in a synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn open_start_form<R: Runtime>(app: AppHandle<R>, agent: String) -> Result<(), String> {
    let defaults = start_form_for(agent, &shared::recent_folders());
    windows::open_form(&app, defaults)
        .map(|_| ())
        .map_err(|error| error.to_string())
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

    fn set_up(agents: Value) -> Vec<Agent> {
        serde_json::from_value(agents).unwrap()
    }

    #[test]
    fn a_session_with_an_agent_starts_from_the_form_in_the_folder_last_used() {
        let recent = [
            Recent::new("/work/site", "codex", 2),
            Recent::new("/notes", "claude", 1),
        ];
        let form = start_form_for("pi-gpt".into(), &recent);
        assert_eq!(form.agent.as_deref(), Some("pi-gpt"));
        assert_eq!(form.cwd, Some(PathBuf::from("/work/site")));
        assert_eq!(form.resume, None);
        assert_eq!(start_form_for("pi-gpt".into(), &[]).cwd, None);
    }

    #[test]
    fn a_sign_in_starts_this_program_again_for_the_agent_by_its_id_alone() {
        let agents = set_up(json!([{
            "id": "work", "kind": "claude", "configDir": "/w",
            "env": { "ANTHROPIC_API_KEY": "sk-secret-value" }
        }]));
        let mut ran = None;
        let signed = sign_in("work", &agents, Path::new("/home/me"), |line, cwd| {
            ran = Some((line.to_string(), cwd.to_path_buf()));
            Ok(true)
        });
        assert_eq!(signed, Ok(()));
        let (line, cwd) = ran.unwrap();
        assert_eq!(cwd, PathBuf::from("/home/me"));
        assert!(
            line.ends_with(" --acp-claude-login --agent=work --login"),
            "{line}"
        );
        assert!(!line.contains("sk-secret-value"), "{line}");
        assert!(!line.contains("/w "), "{line}");
    }

    #[test]
    fn a_sign_in_that_cannot_open_a_terminal_says_what_to_run() {
        let agents = set_up(json!([{ "id": "c", "kind": "codex" }]));
        let refused = sign_in("c", &agents, Path::new("/"), |_, _| Ok(false)).unwrap_err();
        assert!(refused.starts_with("No terminal could be opened; run this in one: "));
        assert!(refused.ends_with(" --acp-codex-login --agent=c --login"));
        let failed = sign_in("c", &agents, Path::new("/"), |_, _| {
            Err(std::io::Error::other("no Terminal"))
        })
        .unwrap_err();
        assert!(failed.starts_with("A terminal could not be opened (no Terminal)"));
    }

    #[test]
    fn only_an_agent_added_that_signs_in_from_a_terminal_is_signed_in() {
        let agents = set_up(json!([{ "id": "o", "kind": "opencode" }]));
        let opened = |_: &str, _: &Path| Ok(true);
        assert_eq!(
            sign_in("o", &agents, Path::new("/"), opened),
            Err("OpenCode does not sign in from a terminal".into())
        );
        assert_eq!(
            sign_in("draft", &agents, Path::new("/"), opened),
            Err("no agent draft is added; add it to sign it in".into())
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
