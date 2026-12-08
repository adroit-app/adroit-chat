//! `adroit-chat://resume` links: a session another program hands over to
//! the app, to continue in a window.

use std::path::{Path, PathBuf};

use tauri::Url;

/// The scheme the app's links are under.
pub const SCHEME: &str = "adroit-chat";

/// The longest session id a link may carry.
const MAX_SESSION: usize = 256;

/// The session a resume link asks to continue.
#[derive(Debug, PartialEq)]
pub struct Resume {
    /// The agent's `id`, or a kind's name.
    pub agent: String,
    pub cwd: PathBuf,
    pub session: String,
}

/// Whether `arg`, a program argument, is one of the app's links.
pub fn is_link(arg: &str) -> bool {
    arg.get(..SCHEME.len() + 1)
        .is_some_and(|start| start.eq_ignore_ascii_case(&format!("{SCHEME}:")))
}

/// The session `link` asks to continue; why not, said to the user. Only an
/// agent the command line names is taken, as `start` sets it up: never a
/// command.
pub fn parse(link: &str, start: &crate::set_up::Start) -> Result<Resume, String> {
    let url = Url::parse(link).map_err(|_| "it is not a link".to_string())?;
    if url.scheme() != SCHEME {
        return Err(format!("it is not an {SCHEME}:// link"));
    }
    if url.host_str() != Some("resume") || !matches!(url.path(), "" | "/") {
        return Err("it asks for something other than resuming a session".into());
    }
    let (mut agent, mut cwd, mut session) = (None, None, None);
    for (key, value) in url.query_pairs() {
        let slot = match key.as_ref() {
            "agent" => &mut agent,
            "cwd" => &mut cwd,
            "session" => &mut session,
            other => return Err(format!("it has a parameter {other} it should not")),
        };
        if slot.replace(value.into_owned()).is_some() {
            return Err(format!("it names {key} twice"));
        }
    }
    let agent = agent.ok_or("it names no agent")?;
    if crate::cli::named(start, &agent).is_none() {
        return Err(format!("it names no agent the app runs: {agent}"));
    }
    let cwd = PathBuf::from(cwd.ok_or("it names no folder")?);
    if !cwd.is_absolute() || !Path::is_dir(&cwd) {
        return Err(format!("{} is no folder", cwd.display()));
    }
    let session = session.ok_or("it names no session")?;
    if !session_id(&session) {
        return Err("its session id is not one".into());
    }
    Ok(Resume {
        agent,
        cwd,
        session,
    })
}

/// Whether `id` can be a session's id: letters, digits and `-`, `_`, `.`
/// and `:`, not starting with `-`, which an agent's command line would take
/// as an option.
fn session_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_SESSION
        && !id.starts_with('-')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    /// `link` read with an agent `work` set up.
    fn read_link(link: &str) -> Result<Resume, String> {
        let start = serde_json::from_value(
            serde_json::json!({ "agents": [{ "id": "work", "kind": "goose" }] }),
        )
        .unwrap();
        parse(link, &start)
    }

    fn link(query: &str) -> String {
        format!("adroit-chat://resume?{query}")
    }

    fn folder() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().display().to_string();
        (dir, path)
    }

    fn encoded(path: &str) -> String {
        path.bytes()
            .map(|byte| match byte {
                b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' => (byte as char).to_string(),
                _ => format!("%{byte:02X}"),
            })
            .collect()
    }

    #[test]
    fn a_resume_link_names_the_agent_the_folder_and_the_session() {
        let (_dir, cwd) = folder();
        assert_eq!(
            read_link(&link(&format!(
                "agent=claude&cwd={}&session=0b6f3c1e-8d2a",
                encoded(&cwd)
            ))),
            Ok(Resume {
                agent: "claude".into(),
                cwd: cwd.into(),
                session: "0b6f3c1e-8d2a".into(),
            })
        );
    }

    #[test]
    fn a_folder_with_spaces_and_other_letters_is_read_back_from_its_encoding() {
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().join("my work ノート&more");
        std::fs::create_dir(&cwd).unwrap();
        let parsed = read_link(&link(&format!(
            "session=s1&agent=codex&cwd={}",
            encoded(&cwd.display().to_string())
        )))
        .unwrap();
        assert_eq!(parsed.cwd, cwd);
    }

    #[test]
    fn only_the_agents_set_up_and_the_kinds_the_command_line_names_are_taken() {
        let (_dir, cwd) = folder();
        let with = |agent: &str| {
            read_link(&link(&format!(
                "agent={agent}&cwd={}&session=s1",
                encoded(&cwd)
            )))
        };
        for agent in [
            "claude",
            "codex",
            "gemini",
            "opencode",
            "goose",
            "qwen",
            "pi",
            "antigravity",
            "work",
        ] {
            assert!(with(agent).is_ok(), "{agent}");
        }
        assert_eq!(
            with("acp"),
            Err("it names no agent the app runs: acp".into())
        );
        assert!(with("sh").is_err());
    }

    #[test]
    fn a_folder_that_is_relative_or_missing_is_refused() {
        assert!(read_link(&link("agent=claude&cwd=work&session=s1")).is_err());
        assert_eq!(
            read_link(&link("agent=claude&cwd=%2Fno%2Fsuch%2Ffolder&session=s1")),
            Err("/no/such/folder is no folder".into())
        );
    }

    #[test]
    fn a_session_id_must_be_one() {
        let (_dir, cwd) = folder();
        let with = |session: &str| {
            read_link(&link(&format!(
                "agent=claude&cwd={}&session={}",
                encoded(&cwd),
                encoded(session)
            )))
        };
        assert!(with("ses_01:a.b-c").is_ok());
        for bad in [
            "",
            "--dangerously-skip-permissions",
            "a b",
            "a;rm",
            "a/b",
            &"x".repeat(MAX_SESSION + 1),
        ] {
            assert_eq!(with(bad), Err("its session id is not one".into()), "{bad}");
        }
    }

    #[test]
    fn a_link_missing_a_parameter_or_with_another_is_refused() {
        let (_dir, cwd) = folder();
        let cwd = encoded(&cwd);
        assert_eq!(
            read_link(&link(&format!("cwd={cwd}&session=s1"))),
            Err("it names no agent".into())
        );
        assert_eq!(
            read_link(&link("agent=claude&session=s1")),
            Err("it names no folder".into())
        );
        assert_eq!(
            read_link(&link(&format!("agent=claude&cwd={cwd}"))),
            Err("it names no session".into())
        );
        assert_eq!(
            read_link(&link(&format!(
                "agent=claude&cwd={cwd}&session=s1&command=sh"
            ))),
            Err("it has a parameter command it should not".into())
        );
        assert_eq!(
            read_link(&link(&format!(
                "agent=claude&agent=codex&cwd={cwd}&session=s1"
            ))),
            Err("it names agent twice".into())
        );
    }

    #[test]
    fn a_link_for_anything_but_resuming_is_refused() {
        assert!(read_link("adroit-chat://start?agent=claude").is_err());
        assert!(read_link("adroit-chat://resume/more?agent=claude").is_err());
        assert!(read_link("https://resume?agent=claude").is_err());
        assert!(read_link("not a link").is_err());
    }

    #[test]
    fn an_argument_is_a_link_when_it_starts_with_the_app_s_scheme() {
        assert!(is_link("adroit-chat://resume?agent=claude"));
        assert!(is_link("ADROIT-CHAT://resume"));
        assert!(!is_link("claude"));
        assert!(!is_link("adroit-chat"));
    }
}
