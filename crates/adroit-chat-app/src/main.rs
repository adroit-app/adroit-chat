//! `adroit-chat`: a window with a coding agent's session in the Chat.

mod cli;
mod menu;
mod settings;

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Mutex;

use base64::Engine;
use cli::Launch;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().collect();
    // A terminal sign-in method starts this program again to run the agent's own login.
    for login in [adroit_chat::run_claude_login, adroit_chat::run_codex_login] {
        match login(&args) {
            Ok(Some(code)) => return ExitCode::from(u8::try_from(code).unwrap_or(1)),
            Ok(None) => {}
            Err(error) => {
                eprintln!("adroit-chat: {error}");
                return ExitCode::FAILURE;
            }
        }
    }
    // Claude Code starts this program again as its permission prompt tool.
    match adroit_chat::serve_permission_tool(&args) {
        Ok(true) => return ExitCode::SUCCESS,
        Ok(false) => {}
        Err(error) => {
            eprintln!("adroit-chat: {error}");
            return ExitCode::FAILURE;
        }
    }
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();
    match run(args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("adroit-chat: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run(args: Vec<OsString>) -> Result<(), Box<dyn std::error::Error>> {
    let here = std::env::current_dir()?;
    let context = tauri::generate_context!();
    let settings_file = settings_path(&context.config().identifier);
    let launch = match cli::launch(
        args,
        &here,
        adroit_chat::permission_helper()?,
        &settings::read(&settings_file),
    ) {
        Ok(launch) => launch,
        Err(error) => error.exit(),
    };
    match launch {
        Launch::Usage => {
            eprintln!("{}", cli::USAGE);
            tauri::Builder::default()
                .setup(|app| {
                    WebviewWindowBuilder::new(app, "usage", WebviewUrl::App("usage.html".into()))
                        .title("Adroit Chat")
                        .inner_size(560.0, 300.0)
                        .build()?;
                    Ok(())
                })
                .run(context)?;
        }
        Launch::Chat { agent, cwd, title } => {
            let label = agent.label();
            let agent_name = label.clone();
            let chat = agent.start(cwd)?;
            let signing = chat.clone();
            let opening = chat.clone();
            let page_settings = settings_file.clone();
            tauri::Builder::default()
                // The Chat attaches images from the system's file dialog.
                .plugin(tauri_plugin_dialog::init())
                .plugin(adroit_chat::plugin::init(chat, move |_app| {
                    json!({ "label": label, "settings": settings::read(&page_settings) })
                }))
                .manage(SettingsFile(settings_file))
                .manage(AboutAgent(Mutex::new(None)))
                .menu(menu::build)
                .on_menu_event(
                    move |app, event| match menu::Action::from_id(event.id().as_ref()) {
                        Some(menu::Action::Zoom(step)) => zoom(app, step),
                        Some(menu::Action::Preferences) => {
                            if let Err(error) = open_preferences(app, None) {
                                tracing::warn!(%error, "could not open Preferences");
                            }
                        }
                        Some(menu::Action::About) => {
                            if let Err(error) = open_preferences(app, Some("about")) {
                                tracing::warn!(%error, "could not open About");
                            }
                        }
                        Some(menu::Action::SignOut) => {
                            let chat = signing.clone();
                            tauri::async_runtime::spawn(async move {
                                if let Err(error) = chat.logout().await {
                                    tracing::warn!(error = %error.message, "could not sign out");
                                }
                            });
                        }
                        None => {}
                    },
                )
                .invoke_handler(tauri::generate_handler![
                    zoom_in,
                    preferences_load,
                    preferences_save,
                    preferences_about
                ])
                .setup(move |app| {
                    // About names the agent, and the ACP it speaks once the session says.
                    let handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        let Ok(info) = opening.info().await else {
                            return;
                        };
                        let line = menu::about_line(&agent_name, info.protocol, &info.acp);
                        if let Ok(mut agent) = handle.state::<AboutAgent>().0.lock() {
                            *agent = Some(line);
                        }
                    });
                    WebviewWindowBuilder::new(app, "chat", adroit_chat::plugin::page_url())
                        .initialization_script(menu::ZOOM_IN_SCRIPT)
                        // Files dropped on the window reach the page, which attaches images.
                        .disable_drag_drop_handler()
                        .title(title)
                        .inner_size(880.0, 820.0)
                        .min_inner_size(420.0, 360.0)
                        .build()?;
                    Ok(())
                })
                .run(context)?;
        }
    }
    Ok(())
}

/// Where the user's settings are kept: `settings.json` in the app's
/// configuration folder, as Tauri names it for `identifier`.
fn settings_path(identifier: &str) -> PathBuf {
    dirs::config_dir()
        .unwrap_or_default()
        .join(identifier)
        .join(settings::FILE)
}

/// The settings file, for the commands and the menu.
struct SettingsFile(PathBuf);

fn settings_file<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    app.state::<SettingsFile>().0.clone()
}

/// Tells every window the settings that now apply.
fn send_settings<R: Runtime>(app: &AppHandle<R>, settings: &Value) {
    if let Err(error) = adroit_chat::plugin::send_settings(app, settings) {
        tracing::warn!(%error, "could not send the settings");
    }
}

/// Scales the Chat's text by `step`, keeps the scale in the settings and
/// shows it in every Chat at once.
fn zoom<R: Runtime>(app: &AppHandle<R>, step: settings::Zoom) {
    let path = settings_file(app);
    let loaded = settings::load(&path);
    let scale = settings::zoomed(settings::font_scale(&loaded.settings), step);
    let applied = if loaded.readable {
        let file = settings::with_font_scale(loaded.file, scale);
        if let Err(error) = settings::write(&path, &file) {
            tracing::warn!(path = %path.display(), %error, "could not keep the font scale");
        }
        settings::load(&path).settings
    } else {
        // A file that could not be read is the user's to mend, not to be written over.
        tracing::warn!(path = %path.display(), "the settings could not be read; zoom is not kept");
        settings::with_font_scale(loaded.settings, scale)
    };
    send_settings(app, &applied);
}

/// Cmd++ in the page, which no menu item takes.
#[tauri::command]
fn zoom_in<R: Runtime>(app: AppHandle<R>) {
    zoom(&app, settings::Zoom::In);
}

/// The settings file and its problems, for the Preferences window.
#[tauri::command]
fn preferences_load<R: Runtime>(app: AppHandle<R>) -> Value {
    let path = settings_file(&app);
    let loaded = settings::load(&path);
    json!({
        "path": path,
        "file": loaded.file,
        "problems": loaded.problems,
        "readable": loaded.readable,
    })
}

/// Saves the settings the Preferences window made and applies them at once;
/// the problems when they do not hold, and nothing saved.
#[tauri::command]
fn preferences_save<R: Runtime>(
    app: AppHandle<R>,
    settings: Value,
) -> Result<Value, Vec<settings::Problem>> {
    let path = settings_file(&app);
    let loaded = settings::save(&path, settings)?;
    send_settings(&app, &loaded.settings);
    Ok(preferences_load(app))
}

/// The one Preferences window, on `section` when one is named: brought to
/// the front when it is open.
fn open_preferences<R: Runtime>(app: &AppHandle<R>, section: Option<&str>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(PREFERENCES) {
        if let Some(section) = section {
            window.eval(format!("location.hash = {}", json!(section)))?;
        }
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    let page = match section {
        Some(section) => format!("preferences.html#{section}"),
        None => "preferences.html".into(),
    };
    WebviewWindowBuilder::new(app, PREFERENCES, adroit_chat::plugin::page_url_of(&page))
        .title("Settings")
        .inner_size(760.0, 560.0)
        .min_inner_size(600.0, 420.0)
        .build()?;
    Ok(())
}

/// What About says of the agent the window runs; none before the session says.
struct AboutAgent(Mutex<Option<String>>);

/// What About in Settings says of the app: its name and version, the agent
/// it runs, the folder its settings are kept in, and its icon.
#[tauri::command]
fn preferences_about<R: Runtime>(app: AppHandle<R>) -> Value {
    let info = app.package_info();
    let agent = app
        .state::<AboutAgent>()
        .0
        .lock()
        .ok()
        .and_then(|agent| agent.clone());
    let folder = settings_file(&app)
        .parent()
        .map(|folder| folder.to_path_buf());
    let icon =
        base64::engine::general_purpose::STANDARD.encode(include_bytes!("../icons/128x128@2x.png"));
    json!({
        "name": info.name,
        "version": info.version.to_string(),
        "agent": agent,
        "folder": folder,
        "icon": format!("data:image/png;base64,{icon}"),
    })
}

/// The Preferences window's label.
const PREFERENCES: &str = "preferences";
