//! The window's Tauri plugin, `adroit-chat`: the commands the Chat's page
//! calls (`@adroit-app/chat-tauri`, `@adroit-app/chat-core/host`), and the
//! sessions the app runs in-process, each bound to the window that shows it.
//!
//! Each window's page reaches the session the app bound to that window, and
//! closing the window ends it. The app's capability grants the page
//! `adroit-chat:default`.

mod bound;

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use adroit_chat::Chat;
use adroit_chat::bridge::{ToUi, UiError};
use adroit_chat::host::{Request, Services};
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::ipc::{Invoke, InvokeBody, InvokeError};
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use bound::Windows;

/// The plugin's name, as the page calls its commands and the capability
/// grants them.
pub const NAME: &str = "adroit-chat";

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
    let commands = commands();
    Builder::new(NAME)
        .invoke_handler(move |invoke| match host_request(&invoke) {
            Some(request) => serve(invoke, request),
            None => commands(invoke),
        })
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

/// The plugin's own commands: the session's and the image viewer's.
fn commands<R: Runtime>() -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        session,
        connect,
        prompt,
        cancel,
        queue_remove,
        answer,
        authenticate,
        sign_in_terminal,
        open_image,
        image,
        set_title,
        set_config_option
    ]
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

fn with_page(info: adroit_chat::SessionInfo, page: &Value) -> Value {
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

/// The request `invoke` makes when it is one the crate's host services answer.
fn host_request<R: Runtime>(invoke: &Invoke<R>) -> Option<Request> {
    let InvokeBody::Json(args) = invoke.message.payload() else {
        return None;
    };
    Request::parse(invoke.message.command(), args.clone()).ok()
}

/// Answers `request` with the host's services, in the window `invoke` came from.
fn serve<R: Runtime>(invoke: Invoke<R>, request: Request) -> bool {
    let window = invoke.message.webview().window();
    invoke.resolver.respond_async(async move {
        services(window.app_handle())?
            .serve(request, Some(&window))
            .await
            .map_err(InvokeError::from)
    });
    true
}

fn services<R: Runtime>(app: &AppHandle<R>) -> Result<Services, UiError> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| UiError::invalid(error.to_string()))?;
    Ok(Services::new(cache.join("images")))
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
        crate::windows::page_url(&format!("viewer.html?id={id}")),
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
    match adroit_chat::terminal::open(&line, &cwd) {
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
    include!("../commands.rs");

    #[test]
    fn the_pages_may_make_every_request_the_crate_serves() {
        for request in adroit_chat::host::REQUESTS {
            assert!(COMMANDS.contains(request), "{request}");
        }
    }
}
