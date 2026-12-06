//! What the start form offers: the agents set up in `agents.toml`, which
//! Adroit Chat and Adroit share, the folders from the sources and the
//! default agent the app's settings hold, and the folders sessions started
//! in lately.

pub mod agents;
pub mod file;
pub mod folders;
pub mod paths;
pub mod recent;

use adroit_chat::agent::Agent;
use serde::Deserialize;
use serde_json::{Value, json};

use folders::Folders;

/// What the start form offers sessions from, as it applies.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Start {
    #[serde(default)]
    pub agents: Vec<Agent>,
    #[serde(default)]
    pub default_agent: Option<String>,
    #[serde(default)]
    pub folders: Folders,
}

impl Start {
    /// `agents`, with the folder sources and the default agent `settings`
    /// hold as they apply.
    pub fn of(agents: Vec<Agent>, settings: &Value) -> Self {
        let from_settings = json!({
            "defaultAgent": settings.get("defaultAgent"),
            "folders": settings.get("folders"),
        });
        let mut start: Start = serde_json::from_value(from_settings).unwrap_or_default();
        start.agents = agents;
        start
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn the_folder_sources_and_the_default_agent_come_from_the_settings() {
        let agents = vec![Agent::by_itself("goose").unwrap()];
        let start = Start::of(
            agents.clone(),
            &json!({
                "theme": "dark",
                "defaultAgent": "goose",
                "folders": { "pinned": ["~/notebook"], "recent": 0 }
            }),
        );
        assert_eq!(start.agents, agents);
        assert_eq!(start.default_agent.as_deref(), Some("goose"));
        assert_eq!(start.folders.pinned, ["~/notebook"]);
        assert_eq!(start.folders.recent, Some(0));
        assert_eq!(Start::of(Vec::new(), &json!({})), Start::default());
    }
}
