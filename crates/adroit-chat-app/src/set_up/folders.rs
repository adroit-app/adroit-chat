//! The folders the start form offers, as the settings keep them.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// How many folders sessions started in are kept unless `recent` says.
pub const RECENT: usize = 20;

/// The folders the settings keep (`folders`).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folders {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recent: Option<usize>,
    /// Where a session starts when no folder is chosen, in place of the app's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scratch: Option<PathBuf>,
}

impl Folders {
    /// How many folders sessions started in are kept.
    pub fn recent_kept(&self) -> usize {
        self.recent.unwrap_or(RECENT)
    }
}
