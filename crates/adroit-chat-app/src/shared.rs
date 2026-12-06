//! What the start form reads, each time it is needed: the agents set up in
//! `agents.toml`, which the app shares with Adroit, the folder sources and
//! the default agent in the app's settings, and the folders sessions
//! started in lately.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use adroit_chat::Agent;

use crate::set_up::recent::{self, Recent};
use crate::set_up::{Start, agents, file, paths};
use crate::settings;

/// Where the app's settings are kept, once the app knows.
static SETTINGS: OnceLock<PathBuf> = OnceLock::new();

/// Keeps the app's settings at `path` from now on.
pub fn keep_settings_at(path: PathBuf) {
    let _ = SETTINGS.set(path);
}

/// Where the app's settings are kept; none before the app knows.
pub fn settings_file() -> Option<&'static Path> {
    SETTINGS.get().map(PathBuf::as_path)
}

/// What the start form offers as the files are now; nothing set up from a
/// file there is none of or that cannot be read.
pub fn start() -> Start {
    let agents = paths::agents_file()
        .map(|path| file::load(&path).agents)
        .unwrap_or_default();
    let settings = settings_file()
        .map(|path| settings::load(path).settings)
        .unwrap_or_default();
    Start::of(agents, &settings)
}

/// The agent `id` names in `agents.toml` as it is now, or else the kind it
/// names, as it runs by itself.
pub fn agent(id: &str) -> Option<Agent> {
    agents::named(&start(), id)
}

/// The folders sessions started in lately, as many as the settings keep.
pub fn recent_folders() -> Vec<Recent> {
    let Some(path) = paths::recent_file() else {
        return Vec::new();
    };
    recent::read(&path, start().folders.recent_kept())
}

/// Records `cwd` as where the agent `agent` (its id) started a session.
pub fn record_folder(cwd: PathBuf, agent: String) -> std::io::Result<()> {
    let path = paths::recent_file()
        .ok_or_else(|| std::io::Error::other("no folder to keep the recent folders in"))?;
    recent::record(
        &path,
        Recent::now(cwd, agent),
        start().folders.recent_kept(),
    )
}

/// Forgets the folders sessions started in lately.
pub fn clear_folders() -> std::io::Result<()> {
    match paths::recent_file() {
        Some(path) => recent::clear(&path),
        None => Ok(()),
    }
}
