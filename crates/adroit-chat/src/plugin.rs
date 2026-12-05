//! The Tauri plugin a window shows the Chat with: the commands the Chat's
//! page calls (`@adroit-app/chat-tauri`), and the page itself, served under
//! its own scheme so that any Tauri app can open it beside its own pages.
//!
//! ```no_run
//! # fn run(chat: adroit_chat::Chat, context: tauri::Context) -> tauri::Result<()> {
//! tauri::Builder::default()
//!     .plugin(adroit_chat::plugin::init(chat, |_app| serde_json::json!({})))
//!     .setup(|app| {
//!         tauri::WebviewWindowBuilder::new(app, "chat", adroit_chat::plugin::page_url()).build()?;
//!         Ok(())
//!     })
//!     .run(context)
//! # }
//! ```
//!
//! The app's capability grants the page `adroit-chat:default`.

use std::borrow::Cow;
use std::sync::{Arc, Mutex};

use include_dir::{Dir, include_dir};
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::bridge::{ToUi, UiError};
use crate::chat::Chat;

/// The plugin's name, and the scheme the Chat's page is served under.
pub const NAME: &str = "adroit-chat";

static PAGE: Dir<'static> = include_dir!("$ADROIT_CHAT_UI");

/// Where a webview opens the Chat's page.
pub fn page_url() -> tauri::WebviewUrl {
    page_url_of("index.html")
}

/// Where a webview opens the page `path` the plugin serves beside the Chat's,
/// such as the window's Preferences (`preferences.html`).
pub fn page_url_of(path: &str) -> tauri::WebviewUrl {
    // Custom schemes are served as `http://<scheme>.localhost` on Windows and
    // Android, and as `<scheme>://localhost` elsewhere.
    let url = if cfg!(any(windows, target_os = "android")) {
        format!("http://{NAME}.localhost/{path}")
    } else {
        format!("{NAME}://localhost/{path}")
    };
    tauri::WebviewUrl::CustomProtocol(url.parse().expect("a valid URL"))
}

/// The page's file at `path`, with its media type; none when there is no such file.
pub fn page_file(path: &str) -> Option<(&'static [u8], &'static str)> {
    let path = path.trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    let file = PAGE.get_file(path)?;
    let kind = match path.rsplit_once('.').map(|(_, ext)| ext) {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "map") => "application/json",
        Some("wasm") => "application/wasm",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        _ => "application/octet-stream",
    };
    Some((file.contents(), kind))
}

fn respond(path: &str) -> tauri::http::Response<Cow<'static, [u8]>> {
    match page_file(path) {
        Some((body, kind)) => tauri::http::Response::builder()
            .header("Content-Type", kind)
            .body(Cow::Borrowed(body)),
        None => tauri::http::Response::builder()
            .status(404)
            .body(Cow::Borrowed(&b"not found"[..])),
    }
    .expect("a response")
}

/// The Chat and what the page is told besides the session.
struct Hosted {
    chat: Chat,
    page: Mutex<Value>,
}

impl Hosted {
    fn page(&self) -> Value {
        self.page
            .lock()
            .map(|page| page.clone())
            .unwrap_or(Value::Null)
    }
}

/// The event the page hears the user's settings by when they change, as
/// `@adroit-app/chat-tauri`'s `listenSettings` listens for it.
pub const SETTINGS_EVENT: &str = "adroit-chat:settings";

/// Tells every page the user's settings changed to `settings`, which apply at
/// once; a page opened after is told them with the session.
pub fn send_settings<R: Runtime>(app: &AppHandle<R>, settings: &Value) -> tauri::Result<()> {
    if let Some(hosted) = app.try_state::<Hosted>()
        && let Ok(mut page) = hosted.page.lock()
        && let Some(page) = page.as_object_mut()
    {
        page.insert("settings".into(), settings.clone());
    }
    app.emit(SETTINGS_EVENT, settings)
}

/// The plugin for `chat`. `page` gives what the page is told besides the
/// session, such as the user's settings (`settings`) and the agent's name
/// for the title (`label`); it is called once, when the app starts.
pub fn init<R, F>(chat: Chat, page: F) -> TauriPlugin<R>
where
    R: Runtime,
    F: FnOnce(&AppHandle<R>) -> Value + Send + 'static,
{
    Builder::new(NAME)
        .invoke_handler(tauri::generate_handler![
            session,
            connect,
            prompt,
            cancel,
            queue_remove,
            answer,
            authenticate,
            sign_in_terminal,
            complete_path,
            open_location,
            open_link
        ])
        .register_uri_scheme_protocol(NAME, |_ctx, request| respond(request.uri().path()))
        .setup(move |app, _api| {
            let page = page(app);
            app.manage(Hosted {
                chat,
                page: Mutex::new(page),
            });
            Ok(())
        })
        .on_event(|app, event| {
            if let tauri::RunEvent::Exit = event
                && let Some(hosted) = app.try_state::<Hosted>()
            {
                // The agent is told the session ends before the program does.
                let chat = hosted.chat.clone();
                let closed = tauri::async_runtime::block_on(async move {
                    tokio::time::timeout(CLOSING, chat.close()).await
                });
                if !matches!(closed, Ok(Ok(()))) {
                    tracing::warn!("the session did not close in time");
                }
            }
        })
        .build()
}

/// How long the program waits, as it exits, for the agent to close the session.
const CLOSING: std::time::Duration = std::time::Duration::from_secs(2);

/// The session, once open, with what the host tells the page.
#[tauri::command]
async fn session(hosted: State<'_, Hosted>) -> Result<Value, UiError> {
    let info = hosted.chat.info().await?;
    Ok(with_page(info, &hosted.page()))
}

fn with_page(info: crate::chat::SessionInfo, page: &Value) -> Value {
    let mut value = serde_json::to_value(info).unwrap_or(Value::Null);
    if let (Some(value), Some(page)) = (value.as_object_mut(), page.as_object()) {
        for (key, field) in page {
            value.entry(key.clone()).or_insert_with(|| field.clone());
        }
    }
    value
}

/// Signs in with `method_id` and resolves with the session, opened if it
/// was waiting for the sign-in.
#[tauri::command]
async fn authenticate(hosted: State<'_, Hosted>, method_id: String) -> Result<Value, UiError> {
    let info = hosted.chat.authenticate(method_id).await?;
    Ok(with_page(info, &hosted.page()))
}

/// The paths completing `query` in the session's folder, for the Chat's `@`.
#[tauri::command]
async fn complete_path(
    hosted: State<'_, Hosted>,
    query: String,
) -> Result<Vec<crate::paths::PathItem>, UiError> {
    let cwd = hosted.chat.info().await?.cwd;
    // Walking a folder blocks; it runs off the runtime's threads.
    tauri::async_runtime::spawn_blocking(move || crate::paths::complete(&cwd, &query, PATHS))
        .await
        .map_err(|e| UiError::invalid(e.to_string()))
}

/// Opens a file the user clicked in the Chat in the system's app for it.
#[tauri::command]
fn open_location(path: String) -> Result<(), UiError> {
    crate::opener::open_file(&path).map_err(|e| UiError::invalid(e.to_string()))
}

/// Opens a web or mail link the user clicked in the system's browser.
#[tauri::command]
fn open_link(url: String) -> Result<(), UiError> {
    if !crate::opener::is_web_link(&url) {
        return Err(UiError::invalid(format!("not a web link: {url}")));
    }
    crate::opener::open(&url).map_err(|e| UiError::invalid(e.to_string()))
}

/// The most paths one completion lists.
const PATHS: usize = 200;

/// Runs terminal sign-in method `method_id` in a terminal window; resolves
/// with the command for the user to run when no terminal could be opened.
#[tauri::command]
async fn sign_in_terminal(
    hosted: State<'_, Hosted>,
    method_id: String,
) -> Result<Option<String>, UiError> {
    let line = hosted
        .chat
        .terminal_command(&method_id)
        .ok_or_else(|| UiError::invalid(format!("no terminal sign-in method {method_id}")))?;
    let cwd = hosted.chat.info().await?.cwd;
    match crate::terminal::open(&line, &cwd) {
        Ok(true) => Ok(None),
        Ok(false) => Ok(Some(line)),
        Err(error) => {
            tracing::warn!(%error, "could not open a terminal");
            Ok(Some(line))
        }
    }
}

/// Starts the messages for the page on `on_message`, the held ones first.
#[tauri::command]
fn connect(hosted: State<'_, Hosted>, on_message: Channel<ToUi>) {
    hosted.chat.attach(Arc::new(move |message| {
        let _ = on_message.send(message);
    }));
}

#[tauri::command]
async fn prompt(
    hosted: State<'_, Hosted>,
    prompt: Value,
    meta: Option<Value>,
    idempotency_key: Option<String>,
) -> Result<Value, UiError> {
    hosted.chat.prompt(prompt, meta, idempotency_key).await
}

#[tauri::command]
fn cancel(hosted: State<'_, Hosted>) {
    hosted.chat.cancel();
}

#[tauri::command]
async fn queue_remove(hosted: State<'_, Hosted>, prompt_id: String) -> Result<bool, UiError> {
    hosted.chat.queue_remove(prompt_id).await
}

#[tauri::command]
fn answer(hosted: State<'_, Hosted>, id: u64, response: Value) -> bool {
    hosted.chat.answer(id, response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_is_served_from_the_root() {
        let (body, kind) = page_file("/").expect("a page");
        assert!(kind.starts_with("text/html"));
        assert!(!body.is_empty());
    }

    #[test]
    fn a_file_the_page_lacks_is_not_found() {
        assert!(page_file("/nothing-here.js").is_none());
        assert_eq!(respond("/nothing-here.js").status(), 404);
    }
}
