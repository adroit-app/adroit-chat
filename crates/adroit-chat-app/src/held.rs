//! Which window holds which session: a session runs in one window at most.

use std::collections::HashMap;
use std::sync::Mutex;

/// A session as an agent knows it: the agent's `id`, and the session's id.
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
}

/// The sessions the app's windows hold, by window label: the one each
/// shows, and while it switches, the one it switches to.
#[derive(Default)]
pub struct Held {
    windows: Mutex<HashMap<String, Vec<Key>>>,
}

impl Held {
    /// The window holding `key`, if any.
    pub fn holder(&self, key: &Key) -> Option<String> {
        let windows = self.windows.lock().ok()?;
        windows
            .iter()
            .find(|(_, held)| held.contains(key))
            .map(|(label, _)| label.clone())
    }

    /// The window holding `key` other than `label`, if any.
    pub fn held_elsewhere(&self, key: &Key, label: &str) -> Option<String> {
        self.holder(key).filter(|holder| holder != label)
    }

    /// Lets the window `label` hold `key` alone, unless another window holds
    /// it: then that window's label.
    pub fn claim(&self, label: &str, key: Key) -> Result<(), String> {
        self.claim_with(label, key, |held, key| *held = vec![key])
    }

    /// Lets the window `label` hold `key` beside what it holds, as the
    /// session it switches to, unless another window holds it: then that
    /// window's label.
    pub fn claim_next(&self, label: &str, key: Key) -> Result<(), String> {
        self.claim_with(label, key, |held, key| {
            if !held.contains(&key) {
                held.push(key);
            }
        })
    }

    fn claim_with(
        &self,
        label: &str,
        key: Key,
        hold: impl FnOnce(&mut Vec<Key>, Key),
    ) -> Result<(), String> {
        let Ok(mut windows) = self.windows.lock() else {
            return Ok(());
        };
        if let Some((holder, _)) = windows
            .iter()
            .find(|(holder, held)| held.contains(&key) && *holder != label)
        {
            return Err(holder.clone());
        }
        hold(windows.entry(label.to_string()).or_default(), key);
        Ok(())
    }

    /// The window `label` no longer holds `key`, a session it did not switch to.
    pub fn give_up(&self, label: &str, key: &Key) {
        if let Ok(mut windows) = self.windows.lock()
            && let Some(held) = windows.get_mut(label)
        {
            held.retain(|held| held != key);
        }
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
    fn a_window_switching_holds_both_sessions_until_it_gives_one_up() {
        let held = Held::default();
        let (shown, next) = (Key::new("claude", "s1"), Key::new("claude", "s2"));
        held.claim("window-1", shown.clone()).unwrap();
        held.claim_next("window-1", next.clone()).unwrap();
        assert_eq!(held.holder(&shown), Some("window-1".into()));
        assert_eq!(held.holder(&next), Some("window-1".into()));
        assert_eq!(
            held.claim("window-2", shown.clone()),
            Err("window-1".into())
        );
        assert_eq!(
            held.claim_next("window-2", next.clone()),
            Err("window-1".into())
        );
        held.give_up("window-1", &next);
        assert_eq!(held.holder(&next), None);
        assert_eq!(held.holder(&shown), Some("window-1".into()));
        held.claim_next("window-1", next.clone()).unwrap();
        held.claim("window-1", next.clone()).unwrap();
        assert_eq!(held.holder(&shown), None);
        assert_eq!(held.holder(&next), Some("window-1".into()));
    }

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
