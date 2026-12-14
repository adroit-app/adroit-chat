//! Where `agents.toml`, the folders used lately and the scratch folder are kept.

use std::path::{Path, PathBuf};

/// `agents.toml` on this machine.
pub fn agents_file() -> Option<PathBuf> {
    agents_file_in(&Environment::current())
}

/// The folders sessions started in lately, on this machine.
pub fn recent_file() -> Option<PathBuf> {
    recent_file_in(&Environment::current())
}

/// The scratch folder: where a session starts when no folder is chosen, on this machine.
pub fn scratch_folder() -> Option<PathBuf> {
    scratch_folder_in(&Environment::current())
}

/// What the files' places depend on.
#[derive(Clone, Debug, Default)]
pub(crate) struct Environment {
    pub home: Option<PathBuf>,
    pub xdg_config_home: Option<PathBuf>,
    pub xdg_state_home: Option<PathBuf>,
    pub xdg_data_home: Option<PathBuf>,
    /// `%APPDATA%` and `%LOCALAPPDATA%`, on Windows.
    pub windows: Option<(PathBuf, PathBuf)>,
}

impl Environment {
    fn current() -> Self {
        let windows = if cfg!(windows) {
            dirs::config_dir().zip(dirs::data_local_dir())
        } else {
            None
        };
        Self {
            home: dirs::home_dir(),
            xdg_config_home: std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from),
            xdg_state_home: std::env::var_os("XDG_STATE_HOME").map(PathBuf::from),
            xdg_data_home: std::env::var_os("XDG_DATA_HOME").map(PathBuf::from),
            windows,
        }
    }
}

pub(crate) fn agents_file_in(env: &Environment) -> Option<PathBuf> {
    let dir = match &env.windows {
        Some((roaming, _)) => roaming.clone(),
        None => base(
            env.xdg_config_home.as_deref(),
            env.home.as_deref(),
            ".config",
        )?,
    };
    Some(dir.join("adroit").join("agents.toml"))
}

pub(crate) fn recent_file_in(env: &Environment) -> Option<PathBuf> {
    let dir = match &env.windows {
        Some((_, local)) => local.clone(),
        None => base(
            env.xdg_state_home.as_deref(),
            env.home.as_deref(),
            ".local/state",
        )?,
    };
    Some(dir.join("adroit").join("recent.json"))
}

pub(crate) fn scratch_folder_in(env: &Environment) -> Option<PathBuf> {
    let dir = match &env.windows {
        Some((_, local)) => local.clone(),
        None => base(
            env.xdg_data_home.as_deref(),
            env.home.as_deref(),
            ".local/share",
        )?,
    };
    Some(dir.join("adroit-chat").join("scratch"))
}

/// An XDG base folder: the variable's path when it is absolute, as the XDG
/// specification asks, or else `fallback` in `home`.
fn base(variable: Option<&Path>, home: Option<&Path>, fallback: &str) -> Option<PathBuf> {
    variable
        .filter(|path| path.is_absolute())
        .map(Path::to_path_buf)
        .or_else(|| home.map(|home| home.join(fallback)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn unix(config: Option<&str>, state: Option<&str>) -> Environment {
        Environment {
            home: Some("/home/me".into()),
            xdg_config_home: config.map(PathBuf::from),
            xdg_state_home: state.map(PathBuf::from),
            xdg_data_home: None,
            windows: None,
        }
    }

    #[test]
    fn the_files_are_under_the_xdg_folders_or_their_defaults_in_home() {
        let plain = unix(None, None);
        assert_eq!(
            agents_file_in(&plain),
            Some("/home/me/.config/adroit/agents.toml".into())
        );
        assert_eq!(
            recent_file_in(&plain),
            Some("/home/me/.local/state/adroit/recent.json".into())
        );
        let set = unix(Some("/cfg"), Some("/st"));
        assert_eq!(agents_file_in(&set), Some("/cfg/adroit/agents.toml".into()));
        assert_eq!(recent_file_in(&set), Some("/st/adroit/recent.json".into()));
    }

    #[test]
    fn the_scratch_folder_is_the_app_s_own_under_the_xdg_data_folder_or_its_default() {
        assert_eq!(
            scratch_folder_in(&unix(None, None)),
            Some("/home/me/.local/share/adroit-chat/scratch".into())
        );
        let set = Environment {
            xdg_data_home: Some("/data".into()),
            ..unix(None, None)
        };
        assert_eq!(
            scratch_folder_in(&set),
            Some("/data/adroit-chat/scratch".into())
        );
        let relative = Environment {
            xdg_data_home: Some("data".into()),
            ..unix(None, None)
        };
        assert_eq!(
            scratch_folder_in(&relative),
            Some("/home/me/.local/share/adroit-chat/scratch".into())
        );
    }

    #[test]
    fn a_relative_xdg_folder_is_passed_over() {
        let relative = unix(Some("cfg"), Some("st"));
        assert_eq!(
            agents_file_in(&relative),
            Some("/home/me/.config/adroit/agents.toml".into())
        );
        assert_eq!(
            recent_file_in(&relative),
            Some("/home/me/.local/state/adroit/recent.json".into())
        );
    }

    #[test]
    fn on_windows_the_files_are_in_the_app_data_folders() {
        let env = Environment {
            windows: Some((
                "C:/Users/me/AppData/Roaming".into(),
                "C:/Users/me/AppData/Local".into(),
            )),
            ..unix(Some("/cfg"), None)
        };
        assert_eq!(
            agents_file_in(&env),
            Some("C:/Users/me/AppData/Roaming/adroit/agents.toml".into())
        );
        assert_eq!(
            recent_file_in(&env),
            Some("C:/Users/me/AppData/Local/adroit/recent.json".into())
        );
        assert_eq!(
            scratch_folder_in(&env),
            Some("C:/Users/me/AppData/Local/adroit-chat/scratch".into())
        );
    }

    #[test]
    fn with_no_home_and_no_xdg_folders_there_is_no_file() {
        let env = Environment::default();
        assert_eq!(agents_file_in(&env), None);
    }
}
