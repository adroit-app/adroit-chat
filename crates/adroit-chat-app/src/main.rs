//! `adroit-chat`: a window with a coding agent's session in the Chat.

mod cli;
mod editing;
mod elsewhere;
mod files;
mod folders;
mod held;
mod link;
#[cfg(unix)]
mod login_path;
mod menu;
mod set_up;
mod settings;
mod shared;
mod start;
mod windows;

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;

use adroit_chat::Agent;
use base64::Engine;
use cli::Launch;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime, WebviewWindowBuilder};

/// A terminal sign-in, for the agent the lookup gives by the id it names.
type Login = fn(&[OsString], fn(&str) -> Option<Agent>) -> std::io::Result<Option<i32>>;

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().collect();
    // A terminal sign-in method starts this program again to run the agent's own login.
    let logins: [Login; 5] = [
        adroit_chat::run_claude_login,
        adroit_chat::run_codex_login,
        adroit_chat::run_goose_login,
        adroit_chat::run_qwen_login,
        adroit_chat::run_antigravity_login,
    ];
    for login in logins {
        match login(&args, shared::agent) {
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
    #[cfg(unix)]
    take_the_login_path();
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

/// Started outside a terminal, takes the `PATH` the user's login shell sets,
/// so the agents and commands found are the ones the user runs.
#[cfg(unix)]
fn take_the_login_path() {
    use std::io::IsTerminal;
    if std::io::stdin().is_terminal() {
        return;
    }
    let Some(shell) = std::env::var_os("SHELL") else {
        return;
    };
    if let Some(path) = login_path::of(shell.as_ref(), std::time::Duration::from_secs(5)) {
        // SAFETY: no other thread runs yet; the runtime and the window start
        // after this.
        unsafe { std::env::set_var("PATH", path) };
    }
}

fn run(args: Vec<OsString>) -> Result<(), Box<dyn std::error::Error>> {
    let here = std::env::current_dir()?;
    let context = tauri::generate_context!();
    let settings_file = settings_path(&context.config().identifier);
    shared::keep_settings_at(settings_file.clone());
    let helper = adroit_chat::permission_helper()?;
    let launch = match cli::launch(args, &here, helper.clone(), &shared::start(), cli::found) {
        Ok(launch) => launch,
        Err(error) => error.exit(),
    };
    let page_settings = settings_file.clone();
    tauri::Builder::default()
        // Started again while it runs, the program hands its command line to
        // the running app, which holds every session, and exits.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            again(app, args, cwd)
        }))
        // adroit-chat:// links: macOS hands them to the running app, the
        // other systems start the program with the link alone.
        .plugin(tauri_plugin_deep_link::init())
        // The Chat attaches images, and the start form picks a folder, from the system's dialogs.
        .plugin(tauri_plugin_dialog::init())
        .plugin(adroit_chat::plugin::init(
            move |_app| json!({ "settings": settings::read(&page_settings) }),
        ))
        .register_uri_scheme_protocol(windows::SCHEME, |_ctx, request| {
            windows::respond(request.uri().path())
        })
        .manage(SettingsFile(settings_file))
        .manage(held::Held::default())
        .manage(windows::Windows::new(helper))
        .menu(menu::build)
        .on_menu_event(
            |app, event| match menu::Action::from_id(event.id().as_ref()) {
                Some(menu::Action::Zoom(step)) => zoom(app, step),
                Some(menu::Action::NewWindow) => {
                    let defaults = app.state::<windows::Windows>().defaults_for_new();
                    if let Err(error) = windows::open_form(app, defaults) {
                        tracing::warn!(%error, "could not open a window");
                    }
                }
                Some(menu::Action::OpenRecent(place)) => {
                    let folders = shared::recent_folders();
                    let Some(folder) = folders.into_iter().nth(place) else {
                        return;
                    };
                    let defaults = cli::Defaults {
                        agent: Some(folder.agent),
                        cwd: Some(folder.cwd),
                        resume: None,
                    };
                    if let Err(error) = windows::open_form(app, defaults) {
                        tracing::warn!(%error, "could not open a window");
                    }
                }
                Some(menu::Action::ClearRecent) => {
                    if let Err(error) = shared::clear_folders() {
                        tracing::warn!(%error, "could not forget the recent folders");
                    }
                    menu::refresh(app);
                }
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
                    let Some(chat) = app.state::<windows::Windows>().focused_session(app) else {
                        return;
                    };
                    tauri::async_runtime::spawn(async move {
                        if let Err(error) = chat.logout().await {
                            tracing::warn!(error = %error.message, "could not sign out");
                        }
                    });
                }
                None => {}
            },
        )
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Focused(true) => {
                window.state::<windows::Windows>().focused(window.label());
            }
            tauri::WindowEvent::Destroyed => {
                window.state::<held::Held>().release(window.label());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            zoom_in,
            preferences_load,
            preferences_save,
            preferences_about,
            agents_load,
            agents_save,
            editing::find_programs,
            editing::agent_sign_in_state,
            editing::agent_sign_in,
            editing::open_start_form,
            windows::start_agents,
            windows::folder_groups,
            windows::recent_folders,
            windows::start_defaults,
            windows::pick_folder,
            windows::list_sessions,
            windows::start_session,
            windows::session_folders,
            windows::complete_folder,
            windows::show_session
        ])
        .setup(move |app| {
            let app = app.handle();
            let form = open(app, launch)?;
            follow_links(app, form);
            Ok(())
        })
        .run(context)?;
    Ok(())
}

/// Opens what `launch` asks for: a session's window, or the form's, whose
/// label it returns.
fn open<R: Runtime>(
    app: &AppHandle<R>,
    launch: Launch,
) -> Result<Option<String>, Box<dyn std::error::Error>> {
    match launch {
        Launch::Chat {
            agent,
            cwd,
            fork: true,
            ..
        } => windows::open_chat(app, *agent, cwd, true).map(|()| None),
        Launch::Chat { agent, cwd, .. } => {
            windows::open_from_command_line(app, *agent, cwd).map(|()| None)
        }
        Launch::Form(defaults) => Ok(Some(windows::open_form(app, defaults)?)),
        Launch::Link(link) => windows::open_link(app, &link).map(|()| None),
    }
}

/// How soon after the app starts a link still takes the place of the form
/// it opened with.
#[cfg(target_os = "macos")]
const LINK_AT_START: std::time::Duration = std::time::Duration::from_secs(5);

/// Opens the links macOS hands to the app. Started for a link, the app is
/// started with no arguments and opens the form first, and the link comes
/// after: the form, still empty, gives way to it.
#[cfg(target_os = "macos")]
fn follow_links<R: Runtime>(app: &AppHandle<R>, form: Option<String>) {
    use tauri_plugin_deep_link::DeepLinkExt;
    let first = std::sync::Mutex::new(form.map(|label| (label, std::time::Instant::now())));
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            if let Err(error) = windows::open_link(&handle, url.as_str()) {
                tracing::warn!(%error, "could not open the link");
            }
        }
        let Some((label, at)) = first.lock().ok().and_then(|mut first| first.take()) else {
            return;
        };
        if at.elapsed() < LINK_AT_START
            && adroit_chat::plugin::session_of(&handle, &label).is_none()
            && let Some(window) = handle.get_webview_window(&label)
        {
            let _ = window.close();
        }
    });
}

/// The other systems start the program with the link, which the command
/// line takes; an AppImage, which no installer registered, registers the
/// scheme itself.
#[cfg(not(target_os = "macos"))]
fn follow_links<R: Runtime>(app: &AppHandle<R>, _form: Option<String>) {
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE").is_some() {
        use tauri_plugin_deep_link::DeepLinkExt;
        if let Err(error) = app.deep_link().register_all() {
            tracing::warn!(%error, "could not register the app's links");
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}

/// Opens what the program started again with `args` in `cwd` asks for, as
/// the first start would have.
fn again<R: Runtime>(app: &AppHandle<R>, args: Vec<String>, cwd: String) {
    let helper = app.state::<windows::Windows>().helper();
    let args = args.into_iter().map(OsString::from);
    let start = shared::start();
    let launched = match cli::launch(args, std::path::Path::new(&cwd), helper, &start, cli::found) {
        Ok(launch) => open(app, launch).map(|_| ()),
        // The second start already said what was wrong with its command line.
        Err(error) => Err(error.into()),
    };
    if let Err(error) = launched {
        tracing::warn!(%error, "could not open what the program was started again for");
    }
}

/// Where the user's settings are kept: `settings.toml` in the app's
/// configuration folder.
fn settings_path(identifier: &str) -> PathBuf {
    config_path(identifier, settings::FILE)
}

/// The file `name` in the app's configuration folder, as Tauri names it for
/// `identifier`.
fn config_path(identifier: &str, name: &str) -> PathBuf {
    dirs::config_dir()
        .unwrap_or_default()
        .join(identifier)
        .join(name)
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

/// `agents.toml`, the agents set up, and its problems, for the Preferences
/// window.
#[tauri::command]
fn agents_load() -> Result<Value, String> {
    let path = crate::set_up::paths::agents_file().ok_or("there is no folder for agents.toml")?;
    Ok(agents_loaded(&path, crate::set_up::file::load(&path)))
}

fn agents_loaded(path: &std::path::Path, loaded: crate::set_up::file::Loaded) -> Value {
    json!({
        "path": path,
        "file": loaded.file,
        "problems": loaded.problems,
        "readable": loaded.readable,
    })
}

/// Sets `agents` in `agents.toml`, as the file is now, and saves it; the
/// problems when it then does not hold, and nothing saved.
#[tauri::command]
fn agents_save(agents: Vec<Value>) -> Result<Value, Vec<crate::set_up::file::Problem>> {
    let path = crate::set_up::paths::agents_file().ok_or_else(|| {
        vec![crate::set_up::file::Problem {
            path: String::new(),
            message: "there is no folder for agents.toml".into(),
        }]
    })?;
    let loaded = crate::set_up::file::update(&path, |file| file["agents"] = Value::Array(agents))?;
    Ok(agents_loaded(&path, loaded))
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
        .maximizable(false)
        .build()
        .and_then(|window| keep_out_of_full_screen(&window))
}

/// What About in Settings says of the app: its name and version, the agent
/// the window last in front runs, the folder its settings are kept in, and its icon.
#[tauri::command]
fn preferences_about<R: Runtime>(app: AppHandle<R>) -> Value {
    let info = app.package_info();
    let agent = app.state::<windows::Windows>().focused_about();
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

/// A settings window stays a window: macOS offers full screen to any window
/// that can be resized, from the keyboard (Globe+F) as well as from the green
/// button, which `maximizable(false)` alone does not take away.
#[cfg(target_os = "macos")]
fn keep_out_of_full_screen<R: Runtime>(window: &tauri::WebviewWindow<R>) -> tauri::Result<()> {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
    let ns_window = window.ns_window()? as usize;
    window.run_on_main_thread(move || {
        // SAFETY: the pointer is the window's NSWindow, used on the main thread.
        let ns_window = unsafe { &*(ns_window as *const NSWindow) };
        let behavior = (ns_window.collectionBehavior()
            - NSWindowCollectionBehavior::FullScreenPrimary
            - NSWindowCollectionBehavior::FullScreenAuxiliary)
            | NSWindowCollectionBehavior::FullScreenNone;
        ns_window.setCollectionBehavior(behavior);
    })
}

#[cfg(not(target_os = "macos"))]
fn keep_out_of_full_screen<R: Runtime>(_window: &tauri::WebviewWindow<R>) -> tauri::Result<()> {
    Ok(())
}
