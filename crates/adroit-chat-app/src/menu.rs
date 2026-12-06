//! The menu bar: the app's menu, File, Edit, View and Window.

use std::path::Path;

use serde_json::Value;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, Runtime};

use crate::settings::Zoom;
use crate::{cli, recent};

/// What a menu item of the app's own does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Zoom(Zoom),
    /// Signs the agent out (`auth/logout`).
    SignOut,
    /// Opens a window with the start form.
    NewWindow,
    /// Opens the Preferences window.
    Preferences,
    /// Opens the Preferences window on About.
    About,
    /// Opens a window with the form filled in for the recent folder at this
    /// place, newest first.
    OpenRecent(usize),
    /// Forgets the recent folders.
    ClearRecent,
}

const ITEMS: &[(Action, &str, &str, &str)] = &[
    (
        Action::NewWindow,
        "file.new-window",
        "New Window",
        "CmdOrCtrl+N",
    ),
    (Action::About, "app.about", "About Adroit Chat", ""),
    (Action::ClearRecent, "file.recent.clear", "Clear Menu", ""),
    (
        Action::Preferences,
        "app.settings",
        "Settings…",
        "CmdOrCtrl+,",
    ),
    (Action::SignOut, "app.sign-out", "Sign Out", ""),
    (
        Action::Zoom(Zoom::Reset),
        "view.actual-size",
        "Actual Size",
        "CmdOrCtrl+0",
    ),
    (
        Action::Zoom(Zoom::In),
        "view.zoom-in",
        "Zoom In",
        "CmdOrCtrl+=",
    ),
    (
        Action::Zoom(Zoom::Out),
        "view.zoom-out",
        "Zoom Out",
        "CmdOrCtrl+-",
    ),
];

impl Action {
    /// The action of the menu item with `id`; none for an item of the system's.
    pub fn from_id(id: &str) -> Option<Self> {
        if let Some(Ok(place)) = id.strip_prefix(RECENT).map(str::parse) {
            return Some(Self::OpenRecent(place));
        }
        ITEMS
            .iter()
            .find(|(_, item, _, _)| *item == id)
            .map(|(action, ..)| *action)
    }

    /// The id, the title and the key of the menu item for this action; no key is "".
    pub fn item(self) -> (&'static str, &'static str, &'static str) {
        let (_, id, title, keys) = ITEMS
            .iter()
            .find(|(action, ..)| *action == self)
            .expect("every action has an item");
        (id, title, keys)
    }
}

/// The prefix of the ids of the recent folders' items, before their place.
const RECENT: &str = "file.recent.";

/// The title of a recent folder's item: the folder, `~` for the home
/// folder, then the agent.
pub fn recent_title(folder: &recent::Folder, home: Option<&Path>) -> String {
    let path = match home.and_then(|home| folder.cwd.strip_prefix(home).ok()) {
        Some(rest) if rest.as_os_str().is_empty() => "~".to_string(),
        Some(rest) => format!("~/{}", rest.display()),
        None => folder.cwd.display().to_string(),
    };
    let agent = match folder.agent.as_str() {
        "acp" => folder.command.clone().unwrap_or_else(|| "ACP".into()),
        name => cli::named(name, &Value::Null, None, Vec::new())
            .map(|agent| agent.label())
            .unwrap_or_else(|| name.to_string()),
    };
    format!("{path} — {agent}")
}

/// File › Open Recent: the folders sessions were started in, and Clear Menu.
fn open_recent<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let folders = app.state::<recent::RecentFolders>().list();
    let home = dirs::home_dir();
    let items = folders
        .iter()
        .enumerate()
        .map(|(place, folder)| {
            let title = recent_title(folder, home.as_deref());
            MenuItem::with_id(app, format!("{RECENT}{place}"), title, true, None::<&str>)
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let submenu = Submenu::new(app, "Open Recent", true)?;
    for item in &items {
        submenu.append(item)?;
    }
    if !items.is_empty() {
        submenu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    let (id, title, _) = Action::ClearRecent.item();
    submenu.append(&MenuItem::with_id(
        app,
        id,
        title,
        !items.is_empty(),
        None::<&str>,
    )?)?;
    Ok(submenu)
}

/// Builds the menu bar again, for Open Recent to list the folders as they
/// are now.
pub fn refresh<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = build(app).and_then(|menu| app.set_menu(menu)) {
        tracing::warn!(%error, "could not list the recent folders in the menu");
    }
}

fn item<R: Runtime>(app: &AppHandle<R>, action: Action) -> tauri::Result<MenuItem<R>> {
    let (id, title, keys) = action.item();
    MenuItem::with_id(app, id, title, true, (!keys.is_empty()).then_some(keys))
}

/// The menu bar.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let name = app.package_info().name.clone();
    let separator = || PredefinedMenuItem::separator(app);
    let app_menu = Submenu::with_items(
        app,
        &name,
        true,
        &[
            &item(app, Action::About)?,
            &separator()?,
            &item(app, Action::Preferences)?,
            &separator()?,
            &item(app, Action::SignOut)?,
            &separator()?,
            &PredefinedMenuItem::services(app, None)?,
            &separator()?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &separator()?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    // The webview's text fields take their clipboard keys from these.
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item(app, Action::NewWindow)?,
            &open_recent(app)?,
            &separator()?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &separator()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item(app, Action::Zoom(Zoom::Reset))?,
            &item(app, Action::Zoom(Zoom::In))?,
            &item(app, Action::Zoom(Zoom::Out))?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?],
    )?;
    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window])
}

/// What About in Settings says of the agent: its name (`AgentSpec::label`), and the ACP
/// it speaks: its version and, from acp-adapter (`SessionInfo.acp`), the v2
/// revision and the SDK.
pub fn about_line(agent: &str, protocol: u8, acp: &Value) -> String {
    let mut line = format!("{agent}, over ACP v{protocol}");
    if let Some(revision) = acp["v2Revision"].as_str() {
        line.push_str(&format!(", revision {revision}"));
    }
    if let Some(sdk) = acp["sdk"].as_str() {
        line.push_str(&format!(", SDK {sdk}"));
    }
    line
}

/// Zooms in on Cmd++ (Ctrl++), the shifted key no menu item can share
/// with Cmd+=, before the Chat's own keys see it.
pub const ZOOM_IN_SCRIPT: &str = r#"
addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key === "+") {
    e.preventDefault();
    e.stopPropagation();
    window.__TAURI_INTERNALS__.invoke("zoom_in");
  }
}, true);
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn each_zoom_item_is_found_again_by_its_id() {
        for zoom in [Zoom::In, Zoom::Out, Zoom::Reset] {
            let (id, ..) = Action::Zoom(zoom).item();
            assert_eq!(Action::from_id(id), Some(Action::Zoom(zoom)));
        }
    }

    #[test]
    fn zoom_takes_the_keys_browsers_take() {
        assert_eq!(Action::Zoom(Zoom::In).item().2, "CmdOrCtrl+=");
        assert_eq!(Action::Zoom(Zoom::Out).item().2, "CmdOrCtrl+-");
        assert_eq!(Action::Zoom(Zoom::Reset).item().2, "CmdOrCtrl+0");
    }

    #[test]
    fn settings_open_on_cmd_comma() {
        let (id, title, keys) = Action::Preferences.item();
        assert_eq!(Action::from_id(id), Some(Action::Preferences));
        assert_eq!((title, keys), ("Settings…", "CmdOrCtrl+,"));
    }

    #[test]
    fn about_is_an_item_of_the_app_s_named_after_it() {
        let (id, title, keys) = Action::About.item();
        assert_eq!(Action::from_id(id), Some(Action::About));
        assert_eq!((title, keys), ("About Adroit Chat", ""));
    }

    #[test]
    fn a_new_window_opens_on_cmd_n() {
        let (id, title, keys) = Action::NewWindow.item();
        assert_eq!(Action::from_id(id), Some(Action::NewWindow));
        assert_eq!((title, keys), ("New Window", "CmdOrCtrl+N"));
    }

    #[test]
    fn sign_out_is_an_item_of_the_app_s_with_no_key() {
        let (id, title, keys) = Action::SignOut.item();
        assert_eq!(Action::from_id(id), Some(Action::SignOut));
        assert_eq!((title, keys), ("Sign Out", ""));
    }

    #[test]
    fn about_names_the_agent_and_the_acp_revision_acp_adapter_speaks() {
        let acp =
            serde_json::json!({ "protocols": [1, 2], "v2Revision": "2026-11-30", "sdk": "5.6.1" });
        assert_eq!(
            about_line("Codex", 2, &acp),
            "Codex, over ACP v2, revision 2026-11-30, SDK 5.6.1"
        );
    }

    #[test]
    fn about_names_another_agent_and_only_its_acp_version() {
        assert_eq!(about_line("gemini", 1, &Value::Null), "gemini, over ACP v1");
    }

    #[test]
    fn a_recent_folder_s_item_is_found_again_by_its_place() {
        assert_eq!(
            Action::from_id("file.recent.3"),
            Some(Action::OpenRecent(3))
        );
        let (id, title, _) = Action::ClearRecent.item();
        assert_eq!(Action::from_id(id), Some(Action::ClearRecent));
        assert_eq!(title, "Clear Menu");
    }

    #[test]
    fn a_recent_folder_is_titled_by_its_path_from_home_and_its_agent() {
        let folder = |cwd: &str, agent: &str, command: Option<&str>| recent::Folder {
            cwd: cwd.into(),
            agent: agent.into(),
            command: command.map(str::to_string),
            at: 0,
        };
        let home = Some(Path::new("/Users/me"));
        assert_eq!(
            recent_title(&folder("/Users/me/work/app", "claude", None), home),
            "~/work/app — Claude Code"
        );
        assert_eq!(
            recent_title(&folder("/Users/me", "codex", None), home),
            "~ — Codex"
        );
        assert_eq!(
            recent_title(&folder("/srv/app", "acp", Some("gemini --acp")), home),
            "/srv/app — gemini --acp"
        );
    }

    #[test]
    fn an_item_of_the_system_s_is_no_action() {
        assert_eq!(Action::from_id("copy"), None);
    }
}
