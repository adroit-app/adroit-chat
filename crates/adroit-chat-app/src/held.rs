//! Which window holds which session: a session runs in one window at most.

use std::collections::HashMap;
use std::sync::Mutex;

/// A session as an agent knows it: the agent's name on the command line
/// (`acp` with its command for an ACP agent), and the session's id.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Key {
    pub agent: String,
    pub session: String,
}

impl Key {
    pub fn new(agent: impl Into<String>, session: impl Into<String>) -> Self {
        Self {
            agent: agent.into(),
            session: session.into(),
        }
    }

    /// The session `session` of the agent named `agent` on the command line,
    /// or of the ACP agent `command` starts.
    pub fn of(agent: &str, command: Option<&str>, session: &str) -> Self {
        if agent != "acp" {
            return Self::new(agent, session);
        }
        let words: Vec<&str> = command.unwrap_or_default().split_whitespace().collect();
        Self::new(format!("acp {}", words.join(" ")), session)
    }
}

/// The sessions the app's windows hold, by window label.
#[derive(Default)]
pub struct Held {
    windows: Mutex<HashMap<String, Key>>,
}

impl Held {
    /// The window holding `key`, if any.
    pub fn holder(&self, key: &Key) -> Option<String> {
        let windows = self.windows.lock().ok()?;
        windows
            .iter()
            .find(|(_, held)| *held == key)
            .map(|(label, _)| label.clone())
    }

    /// The window holding `key` other than `label`, if any.
    pub fn held_elsewhere(&self, key: &Key, label: &str) -> Option<String> {
        self.holder(key).filter(|holder| holder != label)
    }

    /// Lets the window `label` hold `key`, unless another window holds it:
    /// then that window's label.
    pub fn claim(&self, label: &str, key: Key) -> Result<(), String> {
        let Ok(mut windows) = self.windows.lock() else {
            return Ok(());
        };
        if let Some((holder, _)) = windows
            .iter()
            .find(|(holder, held)| **held == key && *holder != label)
        {
            return Err(holder.clone());
        }
        windows.insert(label.to_string(), key);
        Ok(())
    }

    /// The window `label` holds no session any more.
    pub fn release(&self, label: &str) {
        if let Ok(mut windows) = self.windows.lock() {
            windows.remove(label);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn a_session_no_window_holds_can_be_claimed() {
        let held = Held::default();
        assert_eq!(held.claim("window-1", Key::new("claude", "s1")), Ok(()));
        assert_eq!(
            held.holder(&Key::new("claude", "s1")),
            Some("window-1".into())
        );
    }

    #[test]
    fn a_session_another_window_holds_names_that_window() {
        let held = Held::default();
        held.claim("window-1", Key::new("claude", "s1")).unwrap();
        assert_eq!(
            held.claim("window-2", Key::new("claude", "s1")),
            Err("window-1".into())
        );
        assert_eq!(
            held.holder(&Key::new("claude", "s1")),
            Some("window-1".into())
        );
    }

    #[test]
    fn an_acp_agent_s_session_is_known_by_its_command_however_it_is_spaced() {
        assert_eq!(
            Key::of("acp", Some(" gemini  --acp "), "s1"),
            Key::of("acp", Some("gemini --acp"), "s1")
        );
        assert_ne!(
            Key::of("acp", Some("gemini --acp"), "s1"),
            Key::of("acp", Some("other"), "s1")
        );
        assert_eq!(
            Key::of("claude", Some("ignored"), "s1"),
            Key::new("claude", "s1")
        );
    }

    #[test]
    fn the_same_id_from_another_agent_is_another_session() {
        let held = Held::default();
        held.claim("window-1", Key::new("claude", "s1")).unwrap();
        assert_eq!(held.claim("window-2", Key::new("codex", "s1")), Ok(()));
    }

    #[test]
    fn a_window_claiming_again_holds_the_session_it_names_last() {
        let held = Held::default();
        held.claim("window-1", Key::new("claude", "s1")).unwrap();
        held.claim("window-1", Key::new("claude", "s1")).unwrap();
        held.claim("window-1", Key::new("claude", "s2")).unwrap();
        assert_eq!(held.holder(&Key::new("claude", "s1")), None);
        assert_eq!(
            held.holder(&Key::new("claude", "s2")),
            Some("window-1".into())
        );
    }

    #[test]
    fn a_session_is_held_elsewhere_only_by_another_window() {
        let held = Held::default();
        held.claim("window-1", Key::new("claude", "s1")).unwrap();
        assert_eq!(
            held.held_elsewhere(&Key::new("claude", "s1"), "window-1"),
            None
        );
        assert_eq!(
            held.held_elsewhere(&Key::new("claude", "s1"), "window-2"),
            Some("window-1".into())
        );
    }

    #[test]
    fn a_session_whose_window_closed_can_be_claimed_again() {
        let held = Held::default();
        held.claim("window-1", Key::new("claude", "s1")).unwrap();
        held.release("window-1");
        assert_eq!(held.claim("window-2", Key::new("claude", "s1")), Ok(()));
    }
}
