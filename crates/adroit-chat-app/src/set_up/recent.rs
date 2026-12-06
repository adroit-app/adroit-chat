//! The folders sessions started in lately, with the agent each started
//! with, most recent first: kept beside `agents.toml` and added to by every
//! app that starts sessions.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::files::write_json;

/// A folder a session started in.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Recent {
    pub cwd: PathBuf,
    /// The `id` of the agent it started with.
    pub agent: String,
    /// When, in seconds since the Unix epoch.
    pub at: u64,
}

impl Recent {
    pub fn new(cwd: impl Into<PathBuf>, agent: impl Into<String>, at: u64) -> Self {
        Self {
            cwd: cwd.into(),
            agent: agent.into(),
            at,
        }
    }

    /// `cwd`, where `agent` starts now.
    pub fn now(cwd: impl Into<PathBuf>, agent: impl Into<String>) -> Self {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|since| since.as_secs())
            .unwrap_or_default();
        Self::new(cwd, agent, at)
    }
}

/// The folders kept at `path`, at most `kept`; none when the file is
/// missing or cannot be read, and without the entries that cannot.
pub fn read(path: &Path, kept: usize) -> Vec<Recent> {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(file) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    file["folders"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| serde_json::from_value(entry.clone()).ok())
        .take(kept)
        .collect()
}

/// `folders` with `folder` first, its earlier entry taken out, at most `kept`.
pub fn recorded(folders: Vec<Recent>, folder: Recent, kept: usize) -> Vec<Recent> {
    let mut folders: Vec<Recent> = folders
        .into_iter()
        .filter(|older| older.cwd != folder.cwd)
        .collect();
    folders.insert(0, folder);
    folders.truncate(kept);
    folders
}

/// Puts `folder` first in the file at `path`, read again just before, so
/// what another app added is kept; one window of this process at a time.
pub fn record(path: &Path, folder: Recent, kept: usize) -> std::io::Result<()> {
    static RECORDING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _held = RECORDING
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let folders = recorded(read(path, kept), folder, kept);
    write_json(path, &json!({ "folders": folders }))
}

/// Forgets every folder at `path`.
pub fn clear(path: &Path) -> std::io::Result<()> {
    write_json(path, &json!({ "folders": Value::Array(Vec::new()) }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn a_folder_recorded_comes_first_and_once() {
        let folders = vec![
            Recent::new("/a", "claude", 1),
            Recent::new("/b", "codex", 2),
        ];
        let folders = recorded(folders, Recent::new("/b", "work", 3), 20);
        assert_eq!(
            folders,
            [Recent::new("/b", "work", 3), Recent::new("/a", "claude", 1)]
        );
    }

    #[test]
    fn only_as_many_folders_as_are_kept_are_kept() {
        let folders = (0..5)
            .map(|n| Recent::new(format!("/{n}"), "claude", n))
            .collect();
        assert_eq!(
            recorded(folders, Recent::new("/new", "claude", 9), 3).len(),
            3
        );
        assert_eq!(
            recorded(Vec::new(), Recent::new("/new", "claude", 9), 0),
            []
        );
    }

    #[test]
    fn folders_recorded_are_read_back_and_a_bad_file_is_none() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state").join("recent.json");
        assert_eq!(read(&path, 20), []);
        record(&path, Recent::new("/a", "claude", 1), 20).unwrap();
        record(&path, Recent::new("/b", "codex", 2), 20).unwrap();
        assert_eq!(
            read(&path, 20),
            [
                Recent::new("/b", "codex", 2),
                Recent::new("/a", "claude", 1)
            ]
        );
        assert_eq!(read(&path, 1).len(), 1);
        std::fs::write(
            &path,
            r#"{ "folders": [{ "cwd": "/x" }, { "cwd": "/y", "agent": "goose", "at": 4 }] }"#,
        )
        .unwrap();
        assert_eq!(read(&path, 20), [Recent::new("/y", "goose", 4)]);
        std::fs::write(&path, "nonsense").unwrap();
        assert_eq!(read(&path, 20), []);
        clear(&path).unwrap();
        assert_eq!(read(&path, 20), []);
    }

    #[test]
    fn folders_recorded_at_once_in_one_process_are_all_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("recent.json");
        std::thread::scope(|scope| {
            for n in 0..16 {
                let path = &path;
                scope.spawn(move || {
                    record(path, Recent::new(format!("/{n}"), "claude", n), 20).unwrap()
                });
            }
        });
        assert_eq!(read(&path, 20).len(), 16);
    }
}
