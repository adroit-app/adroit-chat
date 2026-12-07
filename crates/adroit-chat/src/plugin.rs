//! The Tauri plugin a window shows the Chat with: the commands the Chat's
//! page calls (`@adroit-app/chat-tauri`), and the page itself, served under
//! its own scheme so that any Tauri app can open it beside its own pages.
//!
//! ```no_run
//! # fn run(chat: adroit_chat::Chat, context: tauri::Context) -> tauri::Result<()> {
//! tauri::Builder::default()
//!     .plugin(adroit_chat::plugin::init(|_app| serde_json::json!({})))
//!     .setup(move |app| {
//!         adroit_chat::plugin::bind(app.handle(), "chat", chat, serde_json::json!({}));
//!         tauri::WebviewWindowBuilder::new(app, "chat", adroit_chat::plugin::page_url()).build()?;
//!         Ok(())
//!     })
//!     .run(context)
//! # }
//! ```
//!
//! Each window's page reaches the session the host bound to that window, and
//! closing the window ends it. The app's capability grants the page
//! `adroit-chat:default`.

use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use include_dir::{Dir, include_dir};
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::bridge::{ToUi, UiError};
use crate::chat::Chat;
use crate::windows::Windows;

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
    if path.starts_with(crate::images::LOCAL_IMAGE_PATH) {
        return match crate::images::local_image(path) {
            Ok((body, kind)) => tauri::http::Response::builder()
                .header("Content-Type", kind)
                .body(Cow::Owned(body)),
            Err(status) => tauri::http::Response::builder()
                .status(status)
                .body(Cow::Borrowed(&b""[..])),
        }
        .expect("a response");
    }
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

/// A session bound to a window, with what that window's page is told besides it.
#[derive(Clone)]
struct Bound {
    chat: Chat,
    page: Value,
}

/// The sessions of the windows, and what every page is told besides them.
struct Hosted {
    sessions: Windows<Bound>,
    page: Mutex<Value>,
    /// The images viewer windows show, by their windows' numbers.
    images: Mutex<HashMap<u64, Value>>,
    next_image: AtomicU64,
}

impl Hosted {
    /// The session bound to the window `label`, and what its page is told:
    /// the host's for every page, under the window's own.
    fn bound(&self, label: &str) -> Result<(Chat, Value), UiError> {
        let bound = self
            .sessions
            .get(label)
            .ok_or_else(|| UiError::invalid(format!("no session in the window {label}")))?;
        let mut page = bound.page;
        if let (Some(page), Ok(shared)) = (page.as_object_mut(), self.page.lock())
            && let Some(shared) = shared.as_object()
        {
            for (key, field) in shared {
                page.entry(key.clone()).or_insert_with(|| field.clone());
            }
        }
        Ok((bound.chat, page))
    }

    fn chat(&self, label: &str) -> Result<Chat, UiError> {
        Ok(self.bound(label)?.0)
    }
}

/// Binds `chat` to the window `label`, whose page reaches it from then on;
/// `page` is what that page is told besides the session, over what the
/// plugin's `page` tells every page. The session ends when the window closes.
pub fn bind<R: Runtime>(app: &AppHandle<R>, label: impl Into<String>, chat: Chat, page: Value) {
    if let Some(hosted) = app.try_state::<Hosted>()
        && let Some(replaced) = hosted.sessions.bind(label, Bound { chat, page })
    {
        close(vec![replaced.chat]);
    }
}

/// The session bound to the window `label`, for a host acting on it, such
/// as signing its agent out from a menu.
pub fn session_of<R: Runtime>(app: &AppHandle<R>, label: &str) -> Option<Chat> {
    Some(app.try_state::<Hosted>()?.sessions.get(label)?.chat)
}

/// Tells each of `chats`' agents its session ends, without waiting.
fn close(chats: Vec<Chat>) {
    for chat in chats {
        tauri::async_runtime::spawn(async move {
            if chat.close().await.is_err() {
                tracing::debug!("a session had ended before its window closed");
            }
        });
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

/// The plugin, with no session yet: the host [`bind`]s one to each window.
/// `page` gives what every page is told besides its session, such as the
/// user's settings (`settings`); it is called once, when the app starts.
pub fn init<R, F>(page: F) -> TauriPlugin<R>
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
            existing_files,
            find_files,
            open_link,
            pick_images,
            open_image,
            image,
            image_actions,
            image_open,
            image_reveal,
            image_share,
            copy_image,
            copy_text,
            set_title,
            set_config_option
        ])
        .register_uri_scheme_protocol(NAME, |_ctx, request| respond(request.uri().path()))
        .setup(move |app, _api| {
            let page = page(app);
            app.manage(Hosted {
                sessions: Windows::new(),
                page: Mutex::new(page),
                images: Mutex::new(HashMap::new()),
                next_image: AtomicU64::new(1),
            });
            Ok(())
        })
        .on_event(|app, event| {
            let Some(hosted) = app.try_state::<Hosted>() else {
                return;
            };
            match event {
                // A window's session ends with it.
                tauri::RunEvent::WindowEvent {
                    label,
                    event: tauri::WindowEvent::Destroyed,
                    ..
                } => close(
                    hosted
                        .sessions
                        .take(label)
                        .map(|b| b.chat)
                        .into_iter()
                        .collect(),
                ),
                // Every agent is told its session ends before the program does.
                tauri::RunEvent::Exit => {
                    let chats: Vec<Chat> = hosted
                        .sessions
                        .drain()
                        .into_iter()
                        .map(|b| b.chat)
                        .collect();
                    let closed = tauri::async_runtime::block_on(async move {
                        tokio::time::timeout(
                            CLOSING,
                            futures::future::join_all(chats.iter().map(|chat| chat.close())),
                        )
                        .await
                    });
                    if closed.is_err() {
                        tracing::debug!("a session did not close in time");
                    }
                }
                _ => {}
            }
        })
        .build()
}

/// How long the program waits, as it exits, for the agent to close the session.
const CLOSING: std::time::Duration = std::time::Duration::from_secs(2);

/// The session, once open, with what the host tells the page.
#[tauri::command]
async fn session<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
) -> Result<Value, UiError> {
    let (chat, page) = hosted.bound(window.label())?;
    Ok(with_page(chat.info().await?, &page))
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

/// Signs in with `method_id`, with `meta` as the request's `_meta` when the
/// page gives one, and resolves with the session, opened if it was waiting
/// for the sign-in.
#[tauri::command]
async fn authenticate<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    method_id: String,
    meta: Option<Value>,
) -> Result<Value, UiError> {
    let (chat, page) = hosted.bound(window.label())?;
    Ok(with_page(
        chat.authenticate_with_meta(method_id, meta).await?,
        &page,
    ))
}

/// The paths completing `query` in the session's folder, for the Chat's `@`,
/// offering names starting with a dot as `hidden` says.
#[tauri::command]
async fn complete_path<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    query: String,
    hidden: Option<crate::paths::Hidden>,
) -> Result<Vec<crate::paths::PathItem>, UiError> {
    let cwd = hosted.chat(window.label())?.info().await?.cwd;
    // Walking a folder blocks; it runs off the runtime's threads.
    tauri::async_runtime::spawn_blocking(move || {
        crate::paths::complete(&cwd, &query, PATHS, hidden.unwrap_or_default())
    })
    .await
    .map_err(|e| UiError::invalid(e.to_string()))
}

/// Those of `paths`, absolute ones, that are there, for the Chat to tell
/// whether a path written in it names a file.
#[tauri::command]
fn existing_files(paths: Vec<String>) -> Vec<String> {
    crate::paths::existing(paths)
}

/// The files under the session's folder whose paths end with `path`, for
/// the Chat to resolve a path written without its folder.
#[tauri::command]
async fn find_files<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    path: String,
) -> Result<Vec<String>, UiError> {
    let cwd = hosted.chat(window.label())?.info().await?.cwd;
    // Walking a folder blocks; it runs off the runtime's threads.
    tauri::async_runtime::spawn_blocking(move || {
        crate::paths::find(&cwd, &path, FOUND, SEARCHING)
            .into_iter()
            .map(|file| file.to_string_lossy().into_owned())
            .collect()
    })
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

/// Images the user picked in the system's file dialog: those read, and why
/// each other could not be.
#[derive(serde::Serialize)]
struct Picked {
    images: Vec<crate::images::ImageFile>,
    refused: Vec<String>,
}

/// Lets the user choose images to attach in the system's file dialog. The
/// host registers `tauri_plugin_dialog` for it; without it this fails.
#[tauri::command]
async fn pick_images<R: Runtime>(app: AppHandle<R>) -> Result<Picked, UiError> {
    use tauri_plugin_dialog::DialogExt;
    if app.try_state::<tauri_plugin_dialog::Dialog<R>>().is_none() {
        return Err(UiError::invalid("the host has no file dialog"));
    }
    let (chosen, picked) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Attach images")
        .add_filter("Images", &["png", "jpg", "jpeg", "gif", "webp"])
        .pick_files(move |paths| {
            let _ = chosen.send(paths);
        });
    let paths = picked.await.ok().flatten().unwrap_or_default();
    let mut images = Vec::new();
    let mut refused = Vec::new();
    for path in paths {
        let read = path
            .into_path()
            .map_err(|error| error.to_string())
            .and_then(|path| crate::images::read(&path));
        match read {
            Ok(image) => images.push(image),
            Err(why) => refused.push(why),
        }
    }
    Ok(Picked { images, refused })
}

/// Opens `image`, as the Chat's `open-image` gives it, in a window of its
/// own: `viewer.html`, labelled `image-<n>`, which the host's capability
/// grants the plugin as it does the Chat's.
#[tauri::command]
async fn open_image<R: Runtime>(
    app: AppHandle<R>,
    hosted: State<'_, Hosted>,
    image: Value,
) -> Result<(), UiError> {
    let id = hosted.next_image.fetch_add(1, Ordering::Relaxed);
    let title = image["name"].as_str().unwrap_or("Image").to_string();
    hosted
        .images
        .lock()
        .map_err(|_| UiError::closed())?
        .insert(id, image);
    tauri::WebviewWindowBuilder::new(
        &app,
        format!("image-{id}"),
        page_url_of(&format!("viewer.html?id={id}")),
    )
    .title(title)
    .inner_size(900.0, 700.0)
    .min_inner_size(320.0, 240.0)
    .build()
    .map_err(|error| UiError::invalid(error.to_string()))?;
    Ok(())
}

/// Renames the session (`session/set_title`).
#[tauri::command]
async fn set_title<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    title: String,
) -> Result<(), UiError> {
    hosted.chat(window.label())?.set_title(title).await
}

/// Sets one of the session's config options (`session/set_config_option`),
/// resolving with every option as the agent then has them.
#[tauri::command]
async fn set_config_option<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    config_id: String,
    value: Value,
) -> Result<Value, UiError> {
    hosted
        .chat(window.label())?
        .set_config_option(config_id, value)
        .await
}

/// The image the viewer window `id` shows.
#[tauri::command]
fn image(hosted: State<'_, Hosted>, id: u64) -> Option<Value> {
    hosted.images.lock().ok()?.get(&id).cloned()
}

/// What the system does with an image the page shows, beyond what the page
/// does: `share` is there where the system has a share sheet.
#[tauri::command]
fn image_actions() -> Value {
    serde_json::json!({ "share": crate::share::AVAILABLE })
}

/// The file `image` is, kept in the app's cache when it has none of its own.
fn image_file<R: Runtime>(
    app: &AppHandle<R>,
    image: &crate::images::ShownImage,
) -> Result<std::path::PathBuf, UiError> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| UiError::invalid(error.to_string()))?
        .join("images");
    crate::images::file_of(image, &cache).map_err(UiError::invalid)
}

/// Opens an image the page shows in the system's app for its type.
#[tauri::command]
fn image_open<R: Runtime>(
    app: AppHandle<R>,
    image: crate::images::ShownImage,
) -> Result<(), UiError> {
    let file = image_file(&app, &image)?;
    crate::opener::open(&file.to_string_lossy()).map_err(|e| UiError::invalid(e.to_string()))
}

/// Shows the file of an image the page shows in the system's file manager.
#[tauri::command]
fn image_reveal<R: Runtime>(
    app: AppHandle<R>,
    image: crate::images::ShownImage,
) -> Result<(), UiError> {
    let file = image_file(&app, &image)?;
    crate::opener::reveal(&file).map_err(|e| UiError::invalid(e.to_string()))
}

/// Offers an image the page shows to the system's share sheet, next to
/// `anchor` in the window that asked.
#[tauri::command]
fn image_share<R: Runtime>(
    app: AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    image: crate::images::ShownImage,
    anchor: crate::share::Anchor,
) -> Result<(), UiError> {
    let file = image_file(&app, &image)?;
    crate::share::share(&window, &file, anchor).map_err(UiError::invalid)
}

/// Puts an image on the system's clipboard: `rgba`, base64 of its rows of
/// RGBA, top first, `width` by `height`.
#[tauri::command]
fn copy_image(width: usize, height: usize, rgba: String) -> Result<(), UiError> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(rgba)
        .map_err(|error| UiError::invalid(error.to_string()))?;
    if bytes.len() != width * height * 4 {
        return Err(UiError::invalid(format!(
            "{} bytes are no {width} by {height} image",
            bytes.len()
        )));
    }
    let image = arboard::ImageData {
        width,
        height,
        bytes: Cow::Owned(bytes),
    };
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_image(image))
        .map_err(|error| UiError::invalid(error.to_string()))
}

/// Puts `text` on the system's clipboard.
#[tauri::command]
fn copy_text(text: String) -> Result<(), UiError> {
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_text(text))
        .map_err(|error| UiError::invalid(error.to_string()))
}

/// The most paths one completion lists.
const PATHS: usize = 200;

/// The most files one search for a written path finds.
const FOUND: usize = 50;

/// How long one search for a written path walks the session's folder.
const SEARCHING: std::time::Duration = std::time::Duration::from_secs(2);

/// Runs terminal sign-in method `method_id` in a terminal window; resolves
/// with the command for the user to run when no terminal could be opened.
#[tauri::command]
async fn sign_in_terminal<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    method_id: String,
) -> Result<Option<String>, UiError> {
    let chat = hosted.chat(window.label())?;
    let line = chat
        .terminal_command(&method_id)
        .ok_or_else(|| UiError::invalid(format!("no terminal sign-in method {method_id}")))?;
    let cwd = chat.info().await?.cwd;
    match crate::terminal::open(&line, &cwd) {
        Ok(true) => Ok(None),
        Ok(false) => Ok(Some(line)),
        Err(error) => {
            tracing::debug!(%error, "could not open a terminal");
            Ok(Some(line))
        }
    }
}

/// Starts the messages for the page on `on_message`, the held ones first.
#[tauri::command]
fn connect<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    on_message: Channel<ToUi>,
) -> Result<(), UiError> {
    hosted
        .chat(window.label())?
        .attach(Arc::new(move |message| {
            let _ = on_message.send(message);
        }));
    Ok(())
}

#[tauri::command]
async fn prompt<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    prompt: Value,
    meta: Option<Value>,
    idempotency_key: Option<String>,
) -> Result<Value, UiError> {
    hosted
        .chat(window.label())?
        .prompt(prompt, meta, idempotency_key)
        .await
}

#[tauri::command]
fn cancel<R: Runtime>(window: tauri::Window<R>, hosted: State<'_, Hosted>) {
    if let Ok(chat) = hosted.chat(window.label()) {
        chat.cancel();
    }
}

#[tauri::command]
async fn queue_remove<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    prompt_id: String,
) -> Result<bool, UiError> {
    hosted.chat(window.label())?.queue_remove(prompt_id).await
}

#[tauri::command]
fn answer<R: Runtime>(
    window: tauri::Window<R>,
    hosted: State<'_, Hosted>,
    id: u64,
    response: Value,
) -> bool {
    hosted
        .chat(window.label())
        .is_ok_and(|chat| chat.answer(id, response))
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
