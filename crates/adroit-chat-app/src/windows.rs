//! The app's windows: each holds one session, or the start form that starts
//! one in it.

use std::borrow::Cow;
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use adroit_chat::{AgentSpec, Chat, PastSession, SessionFolder};
use include_dir::{Dir, include_dir};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::cli::{self, Defaults};
use crate::held::{Held, Key};
use crate::start::{self, Choice};
use crate::{elsewhere, folders, link, menu, recent, settings, settings_file};

/// The scheme the app's own pages, the start form's, are served under.
pub const SCHEME: &str = "adroit-chat-app";

static PAGES: Dir<'static> = include_dir!("$ADROIT_CHAT_APP_UI");

/// The app's page at `path`, as the scheme serves it.
pub fn respond(path: &str) -> tauri::http::Response<Cow<'static, [u8]>> {
    let path = path.trim_start_matches('/');
    let found = PAGES.get_file(path).map(|file| {
        let kind = match path.rsplit_once('.').map(|(_, ext)| ext) {
            Some("html") => "text/html; charset=utf-8",
            Some("js") => "text/javascript; charset=utf-8",
            Some("css") => "text/css; charset=utf-8",
            Some("wasm") => "application/wasm",
            _ => "application/octet-stream",
        };
        (file.contents(), kind)
    });
    match found {
        Some((body, kind)) => tauri::http::Response::builder()
            .header("Content-Type", kind)
            .body(Cow::Borrowed(body)),
        None => tauri::http::Response::builder()
            .status(404)
            .body(Cow::Borrowed(&b"not found"[..])),
    }
    .expect("a response")
}

/// Where a webview opens the app's page `path`.
fn page_url(path: &str) -> WebviewUrl {
    // Custom schemes are served as `http://<scheme>.localhost` on Windows and
    // Android, and as `<scheme>://localhost` elsewhere.
    let url = if cfg!(any(windows, target_os = "android")) {
        format!("http://{SCHEME}.localhost/{path}")
    } else {
        format!("{SCHEME}://localhost/{path}")
    };
    WebviewUrl::CustomProtocol(url.parse().expect("a valid URL"))
}

/// What the app keeps of its windows.
pub struct Windows {
    next: AtomicU64,
    /// Claude Code's permission prompt tool, as every Claude session serves it.
    helper: Vec<OsString>,
    /// What a window's form starts with, or what its session was started with.
    defaults: Mutex<HashMap<String, Defaults>>,
    /// What About says of the agent each window runs, once its session says.
    about: Mutex<HashMap<String, String>>,
    /// The session window last in front.
    focused: Mutex<Option<String>>,
    /// What a window's form says first, why what it was opened for did not start.
    problems: Mutex<HashMap<String, String>>,
}

impl Windows {
    pub fn new(helper: Vec<OsString>) -> Self {
        Self {
            next: AtomicU64::new(1),
            helper,
            defaults: Mutex::new(HashMap::new()),
            about: Mutex::new(HashMap::new()),
            focused: Mutex::new(None),
            problems: Mutex::new(HashMap::new()),
        }
    }

    /// Claude Code's permission prompt tool, as every Claude session serves it.
    pub fn helper(&self) -> Vec<OsString> {
        self.helper.clone()
    }

    fn label(&self) -> String {
        format!("window-{}", self.next.fetch_add(1, Ordering::Relaxed))
    }

    fn remember(&self, label: &str, defaults: Defaults) {
        if let Ok(mut all) = self.defaults.lock() {
            all.insert(label.to_string(), defaults);
        }
    }

    /// Marks `label` as the window in front, when it is one of the app's.
    pub fn focused(&self, label: &str) {
        if label.starts_with("window-")
            && let Ok(mut focused) = self.focused.lock()
        {
            *focused = Some(label.to_string());
        }
    }

    fn focused_label(&self) -> Option<String> {
        self.focused.lock().ok()?.clone()
    }

    /// What a new window's form starts with: what the window in front was
    /// started with, if any.
    pub fn defaults_for_new(&self) -> Defaults {
        let Some(label) = self.focused_label() else {
            return Defaults::default();
        };
        self.defaults
            .lock()
            .ok()
            .and_then(|all| all.get(&label).cloned())
            .unwrap_or_default()
    }

    /// The session of the window in front.
    pub fn focused_session<R: Runtime>(&self, app: &AppHandle<R>) -> Option<Chat> {
        adroit_chat::plugin::session_of(app, &self.focused_label()?)
    }

    /// What About says of the agent the window in front runs.
    pub fn focused_about(&self) -> Option<String> {
        let label = self.focused_label()?;
        self.about.lock().ok()?.get(&label).cloned()
    }
}

/// The form's defaults for a session of `agent` in `cwd`.
fn defaults_of(agent: &AgentSpec, cwd: PathBuf) -> Defaults {
    let (kind, command) = match agent {
        AgentSpec::Claude { .. } => ("claude", None),
        AgentSpec::Codex { .. } => ("codex", None),
        AgentSpec::Gemini { .. } => ("gemini", None),
        AgentSpec::OpenCode { .. } => ("opencode", None),
        AgentSpec::Goose { .. } => ("goose", None),
        AgentSpec::Qwen { .. } => ("qwen", None),
        AgentSpec::Pi { .. } => ("pi", None),
        AgentSpec::Acp { program, args } => (
            "acp",
            Some(
                std::iter::once(program.clone())
                    .chain(args.iter().cloned())
                    .collect::<Vec<_>>()
                    .join(" "),
            ),
        ),
    };
    Defaults {
        agent: Some(kind.into()),
        cwd: Some(cwd),
        command,
        resume: None,
    }
}

/// The session `agent` continues, if it continues one.
fn resumed(agent: &AgentSpec) -> Option<&str> {
    match agent {
        AgentSpec::Claude { resume, .. }
        | AgentSpec::Codex { resume, .. }
        | AgentSpec::Gemini { resume, .. }
        | AgentSpec::OpenCode { resume }
        | AgentSpec::Goose { resume }
        | AgentSpec::Qwen { resume, .. }
        | AgentSpec::Pi { resume, .. } => resume.as_deref(),
        AgentSpec::Acp { .. } => None,
    }
}

/// The session `session` of the agent `defaults` name.
fn key_of(defaults: &Defaults, session: &str) -> Key {
    Key::of(
        defaults.agent.as_deref().unwrap_or_default(),
        defaults.command.as_deref(),
        session,
    )
}

/// Lets the window `label` hold the session `agent` continues; the window
/// that holds it already, if another does.
fn claim<R: Runtime>(app: &AppHandle<R>, label: &str, agent: &AgentSpec) -> Result<(), String> {
    let Some(session) = resumed(agent) else {
        return Ok(());
    };
    let key = key_of(&defaults_of(agent, PathBuf::new()), session);
    app.state::<Held>().claim(label, key)
}

/// Brings the window `label` to the front.
pub fn bring_forward<R: Runtime>(app: &AppHandle<R>, label: &str) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(label) else {
        return Ok(());
    };
    window.unminimize()?;
    window.show()?;
    window.set_focus()
}

/// What the form says when the session it was to start is open in another window.
const HELD_ELSEWHERE: &str = "That session is open in another window, now in front";

fn window<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    url: WebviewUrl,
    title: &str,
) -> tauri::Result<WebviewWindow<R>> {
    WebviewWindowBuilder::new(app, label, url)
        .initialization_script(menu::ZOOM_IN_SCRIPT)
        // Files dropped on the window reach the page, which attaches images.
        .disable_drag_drop_handler()
        .title(title)
        .inner_size(880.0, 820.0)
        .min_inner_size(420.0, 360.0)
        .build()
}

/// What a window keeps and shows of the session an agent runs in a folder.
struct Session {
    title: String,
    name: String,
    page: Value,
    defaults: Defaults,
}

impl Session {
    fn of(agent: &AgentSpec, cwd: &std::path::Path) -> Self {
        let name = agent.label();
        let (model, mode) = match agent {
            AgentSpec::Claude {
                model,
                permission_mode,
                ..
            } => (model.clone(), permission_mode.clone()),
            AgentSpec::Codex { model, .. }
            | AgentSpec::Gemini { model, .. }
            | AgentSpec::Qwen { model, .. }
            | AgentSpec::Pi { model, .. } => (model.clone(), None),
            AgentSpec::OpenCode { .. } | AgentSpec::Goose { .. } | AgentSpec::Acp { .. } => {
                (None, None)
            }
        };
        Self {
            title: cli::title(cwd, agent),
            page: json!({ "label": name, "model": model, "mode": mode }),
            name,
            defaults: defaults_of(agent, cwd.to_path_buf()),
        }
    }
}

/// Binds `chat`, the session `session` describes, to the window `label`; the window's title.
fn bind<R: Runtime>(app: &AppHandle<R>, label: &str, chat: Chat, session: Session) -> String {
    remember_folder(app, &session.defaults);
    let defaults = session.defaults.clone();
    app.state::<Windows>().remember(label, session.defaults);
    adroit_chat::plugin::bind(app, label, chat.clone(), session.page);
    let name = session.name;
    // About names the agent, and the ACP it speaks, once the session says.
    let handle = app.clone();
    let label = label.to_string();
    tauri::async_runtime::spawn(async move {
        let Ok(info) = chat.info().await else {
            return;
        };
        // A new session is known by its id once it opens.
        if !info.session_id.is_empty()
            && let Err(holder) = handle
                .state::<Held>()
                .claim(&label, key_of(&defaults, &info.session_id))
        {
            tracing::warn!(%holder, session = %info.session_id, "the session is open in two windows");
        }
        let line = menu::about_line(&name, info.protocol, &info.acp);
        if let Ok(mut about) = handle.state::<Windows>().about.lock() {
            about.insert(label, line);
        }
    });
    session.title
}

/// Keeps the folder a session started in, with its agent, as the most
/// recent one, and lists it under File › Open Recent.
fn remember_folder<R: Runtime>(app: &AppHandle<R>, defaults: &Defaults) {
    let (Some(agent), Some(cwd)) = (&defaults.agent, &defaults.cwd) else {
        return;
    };
    let folder = recent::Folder::now(cwd.clone(), agent.clone(), defaults.command.clone());
    if let Err(error) = app.state::<recent::RecentFolders>().record(folder) {
        tracing::warn!(%error, "could not keep the recent folder");
    }
    menu::refresh(app);
}

/// Opens a window with `agent`'s session in `cwd`; brings forward the
/// window that holds it instead, when another does. With `fork`, the window
/// continues a copy of the session `agent` continues, which another window
/// may go on holding.
pub fn open_chat<R: Runtime>(
    app: &AppHandle<R>,
    agent: AgentSpec,
    cwd: PathBuf,
    fork: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let label = app.state::<Windows>().label();
    if !fork && let Err(holder) = claim(app, &label, &agent) {
        bring_forward(app, &holder)?;
        return Ok(());
    }
    let session = Session::of(&agent, &cwd);
    let started = if fork {
        agent.fork(cwd)
    } else {
        agent.start(cwd)
    };
    let chat = started.inspect_err(|_| app.state::<Held>().release(&label))?;
    let title = bind(app, &label, chat, session);
    window(app, &label, adroit_chat::plugin::page_url(), &title)?;
    Ok(())
}

/// Opens what the command line asks for, `agent`'s session in `cwd`, as
/// [`open_chat`] does. A session to continue that may still be running
/// elsewhere opens the start form instead, filled in with it, for the user
/// to say how to continue it; until the agent has listed its sessions to
/// tell, no window opens.
pub fn open_from_command_line<R: Runtime>(
    app: &AppHandle<R>,
    agent: AgentSpec,
    cwd: PathBuf,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(session) = resumed(&agent).map(str::to_string) else {
        return open_chat(app, agent, cwd, false);
    };
    let key = key_of(&defaults_of(&agent, PathBuf::new()), &session);
    if let Some(holder) = app.state::<Held>().holder(&key) {
        bring_forward(app, &holder)?;
        return Ok(());
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let running = match agent.session_list(cwd.clone()).await {
            Ok(list) => {
                elsewhere::listed_may_be_running(&list.sessions, &session, jiff::Timestamp::now())
            }
            Err(error) => {
                tracing::warn!(error = %error.message, "could not list the sessions to continue");
                false
            }
        };
        let opened = if running {
            let mut defaults = defaults_of(&agent, cwd);
            defaults.resume = Some(session);
            open_form(&app, defaults).map(|_| ()).map_err(Into::into)
        } else {
            open_chat(&app, agent, cwd, false)
        };
        if let Err(error) = opened {
            tracing::warn!(%error, "could not open a window");
        }
    });
    Ok(())
}

/// Opens a window with the start form, starting from `defaults`.
pub fn open_form<R: Runtime>(app: &AppHandle<R>, defaults: Defaults) -> tauri::Result<String> {
    let windows = app.state::<Windows>();
    let label = windows.label();
    windows.remember(&label, defaults);
    window(app, &label, page_url("start.html"), "New Session")?;
    Ok(label)
}

/// Opens a window with the start form saying `problem`.
pub fn open_form_saying<R: Runtime>(app: &AppHandle<R>, problem: String) -> tauri::Result<String> {
    let windows = app.state::<Windows>();
    let label = windows.label();
    if let Ok(mut problems) = windows.problems.lock() {
        problems.insert(label.clone(), problem);
    }
    window(app, &label, page_url("start.html"), "New Session")?;
    Ok(label)
}

/// Opens a window continuing the session `link` hands over, or brings
/// forward the window that holds it; a form saying why not, when the link
/// is not one the app takes.
pub fn open_link<R: Runtime>(
    app: &AppHandle<R>,
    link: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let resume = match link::parse(link) {
        Ok(resume) => resume,
        Err(problem) => {
            open_form_saying(app, format!("The link could not be opened: {problem}"))?;
            return Ok(());
        }
    };
    let settings = settings::read(&settings_file(app));
    let helper = app.state::<Windows>().helper();
    let agent = cli::named(&resume.agent, &settings, Some(resume.session), helper)
        .ok_or("the link names no agent the app runs")?;
    open_chat(app, agent, resume.cwd, false)
}

/// What the start form in `window` starts with; the home folder when no
/// folder was given.
#[tauri::command]
pub fn start_defaults<R: Runtime>(app: AppHandle<R>, window: tauri::Window<R>) -> Value {
    let defaults = app
        .state::<Windows>()
        .defaults
        .lock()
        .ok()
        .and_then(|all| all.get(window.label()).cloned())
        .unwrap_or_default();
    let cwd = defaults.cwd.clone().or_else(dirs::home_dir);
    let problem = app
        .state::<Windows>()
        .problems
        .lock()
        .ok()
        .and_then(|mut problems| problems.remove(window.label()));
    json!({
        "problem": problem,
        "agent": defaults.agent,
        "cwd": cwd,
        "command": defaults.command,
        "resume": defaults.resume,
        "home": dirs::home_dir(),
    })
}

/// Lets the user choose the folder the agent works in.
#[tauri::command]
pub async fn pick_folder<R: Runtime>(app: AppHandle<R>, from: Option<PathBuf>) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;
    let (chosen, picked) = tokio::sync::oneshot::channel();
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Choose the folder the agent works in");
    if let Some(from) = from {
        dialog = dialog.set_directory(from);
    }
    dialog.pick_folder(move |folder| {
        let _ = chosen.send(folder);
    });
    picked.await.ok().flatten()?.into_path().ok()
}

/// The sessions the agent chosen in the start form has in the chosen folder,
/// most recent first, for the user to continue one, and whether the agent
/// can continue a copy of one; why not, said to the user.
#[tauri::command]
pub async fn list_sessions<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    choice: Choice,
) -> Result<ListedSessions, String> {
    let settings = settings::read(&settings_file(&app));
    let (name, command) = (choice.agent.clone(), choice.command.clone());
    let (agent, cwd) = start::chosen(choice, &settings, Vec::new())?;
    let list = agent
        .session_list(cwd)
        .await
        .map_err(|error| error.message)?;
    let held = app.state::<Held>();
    let now = jiff::Timestamp::now();
    let sessions = list
        .sessions
        .into_iter()
        .map(|session| {
            let key = Key::of(&name, command.as_deref(), &session.id);
            let open = held.held_elsewhere(&key, window.label()).is_some();
            ListedSession {
                open,
                // A session a window of the app holds runs there, not elsewhere.
                live: !open && elsewhere::may_be_running(session.updated_at.as_deref(), now),
                session,
            }
        })
        .collect();
    Ok(ListedSessions {
        sessions,
        forks: list.forks,
    })
}

/// The sessions the start form offers, and whether the agent forks them.
#[derive(serde::Serialize)]
pub struct ListedSessions {
    sessions: Vec<ListedSession>,
    forks: bool,
}

/// A session the start form offers, whether another window holds it, and
/// whether it may still be running outside the app.
#[derive(serde::Serialize)]
pub struct ListedSession {
    #[serde(flatten)]
    session: PastSession,
    open: bool,
    live: bool,
}

/// Brings forward the window that holds the session `choice` names; false
/// when none does.
#[tauri::command]
pub fn show_session<R: Runtime>(app: AppHandle<R>, choice: Choice) -> bool {
    let Some(session) = choice.resume.as_deref() else {
        return false;
    };
    let key = Key::of(&choice.agent, choice.command.as_deref(), session);
    let Some(holder) = app.state::<Held>().holder(&key) else {
        return false;
    };
    bring_forward(&app, &holder).is_ok()
}

/// Starts the session the form in `window` was filled in for, in that
/// window, and shows it there once the agent runs; why not, when it cannot
/// start, with the form left as it was to send again.
#[tauri::command]
pub async fn start_session<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    choice: Choice,
) -> Result<(), String> {
    let settings = settings::read(&settings_file(&app));
    let helper = app.state::<Windows>().helper.clone();
    let fork = choice.fork;
    let (agent, cwd) = start::chosen(choice, &settings, helper)?;
    let label = window.label().to_string();
    // A copy is a session of its own, claimed by its id once it opens.
    if !fork && let Err(holder) = claim(&app, &label, &agent) {
        bring_forward(&app, &holder).map_err(|error| error.to_string())?;
        return Err(HELD_ELSEWHERE.into());
    }
    let session = Session::of(&agent, &cwd);
    let release = || app.state::<Held>().release(&label);
    let started = if fork {
        agent.fork(cwd)
    } else {
        agent.start(cwd)
    };
    let chat = started.map_err(|error| {
        release();
        error.to_string()
    })?;
    if let Err(error) = chat.info().await {
        release();
        let _ = chat.close().await;
        return Err(error.message);
    }
    let title = bind(&app, window.label(), chat, session);
    window
        .set_title(&title)
        .map_err(|error| error.to_string())?;
    let WebviewUrl::CustomProtocol(url) = adroit_chat::plugin::page_url() else {
        unreachable!("the Chat's page is served under the plugin's scheme");
    };
    window.navigate(url).map_err(|error| error.to_string())
}

/// The folders sessions were started in, most recent first, for the form to
/// offer.
#[tauri::command]
pub fn recent_folders<R: Runtime>(app: AppHandle<R>) -> Vec<recent::Folder> {
    app.state::<recent::RecentFolders>().list()
}

/// The folders the agent chosen in the start form has sessions in, most
/// recently used first; none for an agent that does not list them.
#[tauri::command]
pub async fn session_folders<R: Runtime>(
    app: AppHandle<R>,
    agent: String,
    command: Option<String>,
) -> Result<Vec<SessionFolder>, String> {
    let settings = settings::read(&settings_file(&app));
    let agent = start::agent_of(&agent, command, &settings, None, Vec::new())?;
    agent.session_folders().await.map_err(|error| error.message)
}

/// The folders that complete the last segment of the path typed in the
/// start form.
#[tauri::command]
pub async fn complete_folder(typed: String) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        folders::completions(&typed, dirs::home_dir().as_deref())
    })
    .await
    .unwrap_or_default()
}
