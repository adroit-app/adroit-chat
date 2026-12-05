//! `adroit-chat`: a window with a coding agent's session in the Chat.

mod cli;
mod menu;
mod settings;

use std::ffi::OsString;
use std::process::ExitCode;

use cli::Launch;
use serde_json::json;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().collect();
    // A terminal sign-in method starts this program again to run Claude Code's login.
    match adroit_chat::run_claude_login(&args) {
        Ok(Some(code)) => return ExitCode::from(u8::try_from(code).unwrap_or(1)),
        Ok(None) => {}
        Err(error) => {
            eprintln!("adroit-chat: {error}");
            return ExitCode::FAILURE;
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
    let launch = match cli::launch(args, &here, adroit_chat::permission_helper()?) {
        Ok(launch) => launch,
        Err(error) => error.exit(),
    };
    let context = tauri::generate_context!();
    match launch {
        Launch::Usage => {
            eprintln!("{}", cli::USAGE);
            tauri::Builder::default()
                .setup(|app| {
                    WebviewWindowBuilder::new(app, "usage", WebviewUrl::App("usage.html".into()))
                        .title("adroit-chat")
                        .inner_size(560.0, 300.0)
                        .build()?;
                    Ok(())
                })
                .run(context)?;
        }
        Launch::Chat { agent, cwd, title } => {
            let label = agent.label();
            let chat = agent.start(cwd)?;
            let signing = chat.clone();
            let opening = chat.clone();
            tauri::Builder::default()
                .plugin(adroit_chat::plugin::init(chat, move |app| {
                    let settings = settings_path(app)
                        .map(|path| settings::read(&path))
                        .unwrap_or_else(|_| json!({}));
                    json!({ "label": label, "settings": settings })
                }))
                .menu(menu::build)
                .on_menu_event(
                    move |app, event| match menu::Action::from_id(event.id().as_ref()) {
                        Some(menu::Action::Zoom(step)) => zoom(app, step),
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
                .invoke_handler(tauri::generate_handler![zoom_in])
                .setup(move |app| {
                    // About names the ACP the agent speaks once the session says.
                    let handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        let Ok(info) = opening.info().await else {
                            return;
                        };
                        let about = menu::about_line(info.protocol, &info.acp);
                        match menu::build_with_about(&handle, Some(about)) {
                            Ok(menu) => {
                                let _ = handle.set_menu(menu);
                            }
                            Err(error) => tracing::warn!(%error, "could not name the ACP in About"),
                        }
                    });
                    WebviewWindowBuilder::new(app, "chat", adroit_chat::plugin::page_url())
                        .initialization_script(menu::ZOOM_IN_SCRIPT)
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

/// Where the user's settings are kept.
fn settings_path<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<std::path::PathBuf> {
    Ok(app.path().app_config_dir()?.join(settings::FILE))
}

/// Scales the Chat's text by `step`, keeps the scale in the settings and
/// shows it in every Chat at once.
fn zoom<R: Runtime>(app: &AppHandle<R>, step: settings::Zoom) {
    let Ok(path) = settings_path(app) else {
        return;
    };
    let current = settings::read(&path);
    let scale = settings::zoomed(settings::font_scale(&current), step);
    let next = settings::with_font_scale(current, scale);
    if let Err(error) = settings::write(&path, &next) {
        tracing::warn!(path = %path.display(), %error, "could not keep the font scale");
    }
    if let Err(error) = adroit_chat::plugin::send_settings(app, &next) {
        tracing::warn!(%error, "could not tell the Chat the font scale");
    }
}

/// Cmd++ in the page, which no menu item takes.
#[tauri::command]
fn zoom_in<R: Runtime>(app: AppHandle<R>) {
    zoom(&app, settings::Zoom::In);
}
