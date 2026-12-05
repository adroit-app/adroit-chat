//! `adroit-chat`: a window with a coding agent's session in the Chat.

mod cli;
mod settings;

use std::ffi::OsString;
use std::process::ExitCode;

use cli::Launch;
use serde_json::json;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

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
            tauri::Builder::default()
                .plugin(adroit_chat::plugin::init(chat, move |app| {
                    let settings = app
                        .path()
                        .app_config_dir()
                        .map(|dir| settings::read(&dir.join(settings::FILE)))
                        .unwrap_or_else(|_| json!({}));
                    json!({ "label": label, "settings": settings })
                }))
                .setup(move |app| {
                    WebviewWindowBuilder::new(app, "chat", adroit_chat::plugin::page_url())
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
