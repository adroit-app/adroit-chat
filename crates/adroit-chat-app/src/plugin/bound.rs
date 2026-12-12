//! What each window holds, by the window's label: the plugin keeps a
//! session for every window the host bound one to.

use std::collections::HashMap;
use std::sync::Mutex;

/// Values bound to windows by their labels.
pub(crate) struct Windows<T> {
    bound: Mutex<HashMap<String, T>>,
}

impl<T: Clone> Windows<T> {
    pub(crate) fn new() -> Self {
        Self {
            bound: Mutex::new(HashMap::new()),
        }
    }

    /// Binds `value` to the window `label`; what was bound to it before.
    pub(crate) fn bind(&self, label: impl Into<String>, value: T) -> Option<T> {
        self.bound.lock().ok()?.insert(label.into(), value)
    }

    /// What is bound to the window `label`.
    pub(crate) fn get(&self, label: &str) -> Option<T> {
        self.bound.lock().ok()?.get(label).cloned()
    }

    /// Unbinds the window `label`, as it closes; what was bound to it.
    pub(crate) fn take(&self, label: &str) -> Option<T> {
        self.bound.lock().ok()?.remove(label)
    }

    /// Unbinds every window, as the app exits; what was bound to them.
    pub(crate) fn drain(&self) -> Vec<T> {
        self.bound
            .lock()
            .map(|mut bound| bound.drain().map(|(_, value)| value).collect())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn each_window_reaches_what_was_bound_to_it_alone() {
        let windows = Windows::new();
        windows.bind("window-1", "claude");
        windows.bind("window-2", "codex");
        assert_eq!(windows.get("window-1"), Some("claude"));
        assert_eq!(windows.get("window-2"), Some("codex"));
        assert_eq!(windows.get("window-3"), None);
    }

    #[test]
    fn a_closed_window_gives_back_what_it_held_and_leaves_the_others() {
        let windows = Windows::new();
        windows.bind("window-1", "claude");
        windows.bind("window-2", "codex");
        assert_eq!(windows.take("window-1"), Some("claude"));
        assert_eq!(windows.get("window-1"), None);
        assert_eq!(windows.get("window-2"), Some("codex"));
    }

    #[test]
    fn binding_again_replaces_and_gives_back_the_old() {
        let windows = Windows::new();
        windows.bind("window-1", "claude");
        assert_eq!(windows.bind("window-1", "codex"), Some("claude"));
        assert_eq!(windows.drain(), vec!["codex"]);
        assert_eq!(windows.get("window-1"), None);
    }
}
