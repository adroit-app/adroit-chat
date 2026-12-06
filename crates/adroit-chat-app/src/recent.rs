//! The folders the app started sessions in, most recent first: for the
//! start form and File › Open Recent.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// The file the recent folders are kept in, in the app's configuration folder.
pub const FILE: &str = "recent.json";

/// How many folders are kept.
pub const LIMIT: usize = 20;

/// A folder a session was started in, with the agent that ran there.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub cwd: PathBuf,
    /// The agent's name on the command line, or `acp`.
    pub agent: String,
    /// The command of an ACP agent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    /// When the session started, in seconds since the Unix epoch.
    pub at: u64,
}

impl Folder {
    /// `cwd`, where `agent` (with `command`, for `acp`) starts now.
    pub fn now(cwd: PathBuf, agent: String, command: Option<String>) -> Self {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|since| since.as_secs())
            .unwrap_or_default();
        Self {
            cwd,
            agent,
            command,
            at,
        }
    }
}

/// The folders kept in `path`; none when the file is missing or cannot be
/// read, and without the entries that cannot.
pub fn read(path: &Path) -> Vec<Folder> {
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
        .take(LIMIT)
        .collect()
}

/// `folders` with `folder` first, its earlier entry taken out, kept to
/// [`LIMIT`].
pub fn recorded(folders: Vec<Folder>, folder: Folder) -> Vec<Folder> {
    let mut kept: Vec<Folder> = folders
        .into_iter()
        .filter(|older| older.cwd != folder.cwd)
        .collect();
    kept.insert(0, folder);
    kept.truncate(LIMIT);
    kept
}

/// Writes `folders` to `path` whole: to a file beside it first, which then
/// takes its place, so a reader never sees half of it.
pub fn write(path: &Path, folders: &[Folder]) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(dir)?;
    let mut text = serde_json::to_string_pretty(&json!({ "folders": folders }))
        .map_err(std::io::Error::other)?;
    text.push('\n');
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let partial = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    std::fs::write(&partial, text)?;
    std::fs::rename(&partial, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&partial);
    })
}

/// The recent folders in the app's configuration folder, read and written
/// by one window at a time.
pub struct RecentFolders {
    path: PathBuf,
    lock: Mutex<()>,
}

impl RecentFolders {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    pub fn list(&self) -> Vec<Folder> {
        let _held = self.lock.lock();
        read(&self.path)
    }

    /// Puts `folder` first.
    pub fn record(&self, folder: Folder) -> std::io::Result<()> {
        let _held = self.lock.lock();
        write(&self.path, &recorded(read(&self.path), folder))
    }

    /// Forgets every folder.
    pub fn clear(&self) -> std::io::Result<()> {
        let _held = self.lock.lock();
        write(&self.path, &[])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn folder(cwd: &str, agent: &str, at: u64) -> Folder {
        Folder {
            cwd: cwd.into(),
            agent: agent.into(),
            command: None,
            at,
        }
    }

    #[test]
    fn a_folder_recorded_comes_first() {
        let folders = recorded(vec![folder("/a", "claude", 1)], folder("/b", "codex", 2));
        assert_eq!(
            folders,
            [folder("/b", "codex", 2), folder("/a", "claude", 1)]
        );
    }

    #[test]
    fn a_folder_recorded_again_moves_first_with_the_agent_it_ran_last() {
        let folders = recorded(
            vec![folder("/a", "claude", 2), folder("/b", "claude", 1)],
            folder("/b", "codex", 3),
        );
        assert_eq!(
            folders,
            [folder("/b", "codex", 3), folder("/a", "claude", 2)]
        );
    }

    #[test]
    fn only_the_most_recent_folders_are_kept() {
        let mut folders = Vec::new();
        for at in 0..(LIMIT as u64 + 5) {
            folders = recorded(folders, folder(&format!("/f{at}"), "claude", at));
        }
        assert_eq!(folders.len(), LIMIT);
        assert_eq!(folders[0].cwd, PathBuf::from(format!("/f{}", LIMIT + 4)));
    }

    #[test]
    fn what_is_written_is_read_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config").join(FILE);
        let mut acp = folder("/b", "acp", 2);
        acp.command = Some("gemini --acp".into());
        let folders = vec![acp, folder("/a", "claude", 1)];
        write(&path, &folders).unwrap();
        assert_eq!(read(&path), folders);
        let left: Vec<_> = std::fs::read_dir(path.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(left, [FILE]);
    }

    #[test]
    fn a_missing_file_has_no_folders() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(&dir.path().join(FILE)), []);
    }

    #[test]
    fn a_file_that_is_not_json_has_no_folders_and_is_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        std::fs::write(&path, "{ not json").unwrap();
        assert_eq!(read(&path), []);
        let recent = RecentFolders::new(path.clone());
        recent.record(folder("/a", "claude", 1)).unwrap();
        assert_eq!(recent.list(), [folder("/a", "claude", 1)]);
    }

    #[test]
    fn entries_that_cannot_be_read_are_left_out() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        std::fs::write(
            &path,
            r#"{ "folders": [ { "cwd": "/a" }, { "cwd": "/b", "agent": "codex", "at": 2 }, 3 ] }"#,
        )
        .unwrap();
        assert_eq!(read(&path), [folder("/b", "codex", 2)]);
    }

    #[test]
    fn clearing_forgets_every_folder() {
        let dir = tempfile::tempdir().unwrap();
        let recent = RecentFolders::new(dir.path().join(FILE));
        recent.record(folder("/a", "claude", 1)).unwrap();
        recent.clear().unwrap();
        assert_eq!(recent.list(), []);
    }
}
