//! The app's windows: each holds one session, or the start form that starts
//! one in it.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use adroit_chat::bridge::UiError;
use adroit_chat::{AgentSpec, Chat, PastSession};
use include_dir::{Dir, include_dir};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::cli::{self, Defaults};
use crate::held::{Held, Key};
use crate::start::{self, Choice};
use crate::{elsewhere, folders, link, menu, scratch, shared};

/// The scheme the window's pages — the Chat's, the start form's, the
/// Preferences page's and the image viewer's — are served under.
pub const SCHEME: &str = "adroit-chat-app";

static PAGES: Dir<'static> = include_dir!("$ADROIT_CHAT_APP_UI");

/// What the scheme answers for `path`: one of the pages, or an image the
/// Chat shows from a local file.
pub fn respond(path: &str) -> tauri::http::Response<Cow<'static, [u8]>> {
    if path.starts_with(adroit_chat::images::LOCAL_IMAGE_PATH) {
        return match adroit_chat::images::local_image(path) {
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

/// The page file at `path`, the Chat's at the root, and its media type.
fn page_file(path: &str) -> Option<(&'static [u8], &'static str)> {
    let path = path.trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    let file = PAGES.get_file(path)?;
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

/// Where a webview opens the app's page `path`.
pub fn page_url(path: &str) -> WebviewUrl {
    WebviewUrl::CustomProtocol(page_address(path))
}

fn page_address(path: &str) -> tauri::Url {
    // Custom schemes are served as `http://<scheme>.localhost` on Windows and
    // Android, and as `<scheme>://localhost` elsewhere.
    let url = if cfg!(any(windows, target_os = "android")) {
        format!("http://{SCHEME}.localhost/{path}")
    } else {
        format!("{SCHEME}://localhost/{path}")
    };
    url.parse().expect("a valid URL")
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
    /// The prompt a window's session is to be sent first, as ACP content, once its page connects.
    prompts: Mutex<HashMap<String, Vec<Value>>>,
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
            prompts: Mutex::new(HashMap::new()),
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
        crate::plugin::session_of(app, &self.focused_label()?)
    }

    /// What About says of the agent the window in front runs.
    pub fn focused_about(&self) -> Option<String> {
        let label = self.focused_label()?;
        self.about.lock().ok()?.get(&label).cloned()
    }
}

/// The form's defaults for a session of `agent` in `cwd`; none for the scratch folder.
fn defaults_of(agent: &AgentSpec, cwd: Option<PathBuf>) -> Defaults {
    Defaults {
        agent: Some(agent.agent.id.clone()),
        cwd,
        resume: None,
        pick: false,
    }
}

/// `cwd`, unless it is the scratch folder.
fn chosen_folder(cwd: &std::path::Path) -> Option<PathBuf> {
    let scratch = scratch::folder();
    (scratch.as_deref() != Some(cwd)).then(|| cwd.to_path_buf())
}

/// The session `session` of `agent`.
fn key_of(agent: &AgentSpec, session: &str) -> Key {
    Key::new(&agent.agent.id, session)
}

/// Lets the window `label` hold the session `agent` continues; the window
/// that holds it already, if another does.
fn claim<R: Runtime>(app: &AppHandle<R>, label: &str, agent: &AgentSpec) -> Result<(), String> {
    let Some(session) = agent.resume.as_deref() else {
        return Ok(());
    };
    app.state::<Held>().claim(label, key_of(agent, session))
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

/// What the window says when asked to continue the session it shows.
const SHOWN_HERE: &str = "That session is the one this window shows";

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
        // Until the agent reports its own: the command line's, else what the
        // session starts with.
        let options = agent.starting_options();
        let picked = |id: &str| agent.options.get(id).cloned();
        let default = |id: &str| options.get(id).cloned();
        let model = picked("model")
            .or_else(|| agent.model())
            .or_else(|| default("model"));
        let mode = picked("mode")
            .or_else(|| agent.permission_mode.clone())
            .or_else(|| default("mode"));
        let chosen = chosen_folder(cwd);
        // The page lists and continues sessions by the id: one that names
        // another agent, or none, would reach the wrong one.
        let id = cli::found_again(&shared::start(), &agent.agent).then_some(&agent.agent.id);
        Self {
            title: cli::title(chosen.as_deref(), agent),
            page: json!({
                "label": name,
                "agentId": id,
                "model": model,
                "mode": mode,
            }),
            name,
            defaults: defaults_of(agent, chosen),
        }
    }
}

/// Binds `chat`, the session `session` describes, to the window `label`; the window's title.
fn bind<R: Runtime>(app: &AppHandle<R>, label: &str, chat: Chat, session: Session) -> String {
    remember_folder(app, &session.defaults);
    let agent = session.defaults.agent.clone().unwrap_or_default();
    app.state::<Windows>().remember(label, session.defaults);
    crate::plugin::bind(app, label, chat.clone(), session.page);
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
                .claim(&label, Key::new(agent, &info.session_id))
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
/// recent one, and lists it under File › Open Recent; the scratch folder is
/// not one the user chose, and is left out.
fn remember_folder<R: Runtime>(app: &AppHandle<R>, defaults: &Defaults) {
    let (Some(agent), Some(cwd)) = (&defaults.agent, &defaults.cwd) else {
        return;
    };
    if let Err(error) = shared::record_folder(cwd.clone(), agent.clone()) {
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
    window(app, &label, page_url("index.html"), &title)?;
    Ok(())
}

/// Opens what the command line asks for, `agent`'s session in `cwd`, as
/// [`open_chat`] does; with `latest`, continuing the session last active
/// there, or a new one when there is none; with `fork`, a copy of the
/// session continued, as [`open_chat`] opens one. When the sessions cannot
/// be listed to find the last, the start form opens on them instead, to say
/// why. A session to continue that may still be running elsewhere opens the
/// start form instead, filled in with it, for the user to say how to
/// continue it; until the agent has listed its sessions to tell, no window
/// opens.
pub fn open_from_command_line<R: Runtime>(
    app: &AppHandle<R>,
    mut agent: AgentSpec,
    cwd: PathBuf,
    latest: bool,
    fork: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    if fork && !latest {
        return open_chat(app, agent, cwd, true);
    }
    if !latest {
        let Some(session) = agent.resume.clone() else {
            return open_chat(app, agent, cwd, false);
        };
        if let Some(holder) = app.state::<Held>().holder(&key_of(&agent, &session)) {
            bring_forward(app, &holder)?;
            return Ok(());
        }
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let listed = match agent.session_list(cwd.clone()).await {
            Ok(list) => list.sessions,
            // Which session is the last cannot be told: the start screen lists
            // the sessions again, and says why it cannot.
            Err(error) if latest => {
                tracing::warn!(error = %error.message, "could not list the sessions to continue");
                let mut defaults = defaults_of(&agent, chosen_folder(&cwd));
                defaults.pick = true;
                if let Err(error) = open_form(&app, defaults) {
                    tracing::warn!(%error, "could not open a window");
                }
                return;
            }
            Err(error) => {
                tracing::warn!(error = %error.message, "could not list the sessions to continue");
                Vec::new()
            }
        };
        if latest {
            agent.resume = last_active(&listed).map(|session| session.id.clone());
        }
        let Some(session) = agent.resume.clone() else {
            if let Err(error) = open_chat(&app, agent, cwd, false) {
                tracing::warn!(%error, "could not open a window");
            }
            return;
        };
        if fork {
            if let Err(error) = open_chat(&app, agent, cwd, true) {
                tracing::warn!(%error, "could not open a window");
            }
            return;
        }
        if let Some(holder) = app.state::<Held>().holder(&key_of(&agent, &session)) {
            if let Err(error) = bring_forward(&app, &holder) {
                tracing::warn!(%error, "could not bring the window forward");
            }
            return;
        }
        let running = elsewhere::listed_may_be_running(&listed, &session, jiff::Timestamp::now());
        let opened = if running {
            let mut defaults = defaults_of(&agent, chosen_folder(&cwd));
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

/// The session of `sessions` last active, by when the agent says it was.
fn last_active(sessions: &[PastSession]) -> Option<&PastSession> {
    let at = |session: &PastSession| {
        let at = session.updated_at.as_deref()?;
        at.parse::<jiff::Timestamp>().ok()
    };
    sessions
        .iter()
        .filter_map(|session| Some((at(session)?, session)))
        .max_by_key(|(at, _)| *at)
        .map(|(_, session)| session)
        .or_else(|| sessions.first())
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
    let start = shared::start();
    let resume = match link::parse(link, &start) {
        Ok(resume) => resume,
        Err(problem) => {
            open_form_saying(app, format!("The link could not be opened: {problem}"))?;
            return Ok(());
        }
    };
    let helper = app.state::<Windows>().helper();
    let agent = cli::spec_of(&start, &resume.agent, Some(resume.session), helper)
        .ok_or("the link names no agent the app runs")?;
    open_chat(app, agent, resume.cwd, false)
}

/// What the start form in `window` starts with: the agent the window was
/// opened for, else the one the last session started with, else
/// `defaultAgent`; the folder, none for the scratch folder, which it names.
#[tauri::command]
pub fn start_defaults<R: Runtime>(app: AppHandle<R>, window: tauri::Window<R>) -> Value {
    let defaults = app
        .state::<Windows>()
        .defaults
        .lock()
        .ok()
        .and_then(|all| all.get(window.label()).cloned())
        .unwrap_or_default();
    let agent = defaults.agent.clone().or_else(|| {
        let last = shared::recent_folders().into_iter().next();
        last.map(|folder| folder.agent)
            .or_else(|| shared::start().default_agent)
    });
    let problem = app
        .state::<Windows>()
        .problems
        .lock()
        .ok()
        .and_then(|mut problems| problems.remove(window.label()));
    json!({
        "problem": problem,
        "agent": agent,
        "cwd": defaults.cwd,
        "resume": defaults.resume,
        "pick": defaults.pick,
        "scratch": scratch::folder(),
        "home": dirs::home_dir(),
    })
}

/// An agent the start form offers.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct OfferedAgent {
    id: String,
    name: Option<String>,
    kind: &'static str,
    label: String,
}

/// The agents the start form offers, in order: those set up, or with none
/// set up each kind that runs by itself and is found on the `PATH`.
#[tauri::command]
pub async fn start_agents() -> Vec<OfferedAgent> {
    tauri::async_runtime::spawn_blocking(|| offered_agents(&shared::start(), cli::found))
        .await
        .unwrap_or_default()
}

fn offered_agents(start: &crate::set_up::Start, found: impl Fn(&str) -> bool) -> Vec<OfferedAgent> {
    crate::set_up::agents::offered(start, found)
        .into_iter()
        .map(|agent| OfferedAgent {
            label: agent.label(),
            kind: agent.kind.name(),
            id: agent.id,
            name: agent.name,
        })
        .collect()
}

/// A folder a session started in lately, as the start form offers it.
#[derive(Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFolder {
    path: PathBuf,
    /// The `id` of the agent the session started with.
    agent: String,
    /// When, in RFC 3339.
    used_at: Option<String>,
}

impl From<crate::set_up::recent::Recent> for RecentFolder {
    fn from(recent: crate::set_up::recent::Recent) -> Self {
        let used_at = i64::try_from(recent.at)
            .ok()
            .and_then(|at| jiff::Timestamp::from_second(at).ok())
            .map(|at| at.to_string());
        Self {
            path: recent.cwd,
            agent: recent.agent,
            used_at,
        }
    }
}

/// The folders sessions started in lately, the latest first, each with the
/// agent it started with.
#[tauri::command]
pub fn recent_folders() -> Vec<RecentFolder> {
    offered_recent(shared::recent_folders())
}

/// The folders of `recent` that are still there, each once, however it is reached.
fn offered_recent(recent: Vec<crate::set_up::recent::Recent>) -> Vec<RecentFolder> {
    let mut seen = std::collections::HashSet::new();
    recent
        .into_iter()
        .filter(|folder| {
            folder
                .cwd
                .canonicalize()
                .is_ok_and(|real| real.is_dir() && seen.insert(real))
        })
        .map(RecentFolder::from)
        .collect()
}

/// Lets the user choose the folder the agent works in, in a dialog in front
/// of `window`; none when they cancel, refused with why when the system
/// could not open the dialog.
#[tauri::command]
pub async fn pick_folder<R: Runtime>(
    window: WebviewWindow<R>,
    from: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    adroit_chat::dialog::pick_folder(
        Some(&window),
        "Choose the folder the agent works in",
        from.as_deref(),
    )
    .await
    .map_err(|unopened| unopened.to_string())
}

/// The sessions the agent chosen has in the chosen folder, none for the
/// scratch folder, most recent first, for the user to continue one, and whether the agent
/// can continue a copy of one; why not, said to the user.
#[tauri::command]
pub async fn list_sessions<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    agent: String,
    cwd: Option<PathBuf>,
) -> Result<ListedSessions, UiError> {
    let choice = Choice {
        agent,
        cwd,
        resume: None,
        fork: false,
        options: BTreeMap::new(),
        prompt: None,
    };
    let (agent, cwd) = start::chosen(choice, &shared::start(), Vec::new(), scratch::ready)
        .map_err(UiError::invalid)?;
    let list = agent
        .session_list(cwd)
        .await
        .map_err(|error| UiError::from_acp(&error))?;
    let held = app.state::<Held>();
    let now = jiff::Timestamp::now();
    let sessions = list
        .sessions
        .into_iter()
        .map(|session| {
            let open = held
                .held_elsewhere(&key_of(&agent, &session.id), window.label())
                .is_some();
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

/// The config options a session of the agent chosen would start with in the
/// chosen folder, none for the scratch folder, or `resume` continued there,
/// with `picked` chosen among them, as ACP's `configOptions`; none when the
/// agent does not tell them before a session, and why not when they could
/// not be read.
#[tauri::command]
pub async fn session_options(
    agent: String,
    cwd: Option<PathBuf>,
    resume: Option<String>,
    picked: BTreeMap<String, String>,
) -> Result<Option<Value>, UiError> {
    let choice = Choice {
        agent,
        cwd,
        resume,
        fork: false,
        options: picked,
        prompt: None,
    };
    let (agent, cwd) = start::chosen(choice, &shared::start(), Vec::new(), scratch::ready)
        .map_err(UiError::invalid)?;
    agent
        .session_options(cwd)
        .await
        .map_err(|error| UiError::from_acp(&error))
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

/// Brings forward the window that holds the session `session` of the agent
/// `agent` (its id); false when none does.
#[tauri::command]
pub fn show_session<R: Runtime>(app: AppHandle<R>, agent: String, session: String) -> bool {
    let Some(holder) = app.state::<Held>().holder(&Key::new(agent, session)) else {
        return false;
    };
    bring_forward(&app, &holder).is_ok()
}

/// Starts the session chosen in `window`, in that window in place of what
/// it shows, the start form or another session, and shows it there once
/// the agent runs, to be sent the first prompt chosen; why not, when it
/// cannot start, with the window left as it was.
#[tauri::command]
pub async fn start_session<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    choice: Choice,
) -> Result<(), UiError> {
    let helper = app.state::<Windows>().helper.clone();
    let fork = choice.fork;
    let prompt = choice.prompt.clone().filter(|prompt| !prompt.is_empty());
    let (agent, cwd) = start::chosen(choice, &shared::start(), helper, scratch::ready)
        .map_err(UiError::invalid)?;
    let label = window.label().to_string();
    let held = app.state::<Held>();
    // A copy is a session of its own, claimed by its id once it opens.
    let next = match agent.resume.as_deref() {
        Some(session) if !fork => Some(key_of(&agent, session)),
        _ => None,
    };
    if let Some(key) = &next {
        if held.holder(key).as_deref() == Some(label.as_str()) {
            return Err(UiError::invalid(SHOWN_HERE));
        }
        // The window keeps holding the session it shows until the next one runs.
        if let Err(holder) = held.claim_next(&label, key.clone()) {
            bring_forward(&app, &holder).map_err(|error| UiError::invalid(error.to_string()))?;
            return Err(UiError::invalid(HELD_ELSEWHERE));
        }
    }
    let session = Session::of(&agent, &cwd);
    let release = || {
        if let Some(key) = &next {
            held.give_up(&label, key);
        }
    };
    let started = if fork {
        agent.fork(cwd)
    } else {
        agent.start(cwd)
    };
    let chat = started.map_err(|error| {
        release();
        UiError::invalid(error.to_string())
    })?;
    if let Err(error) = chat.info().await {
        release();
        let _ = chat.close().await;
        return Err(error);
    }
    // The session the window showed closes as the next one is bound.
    match next {
        Some(key) => {
            let _ = held.claim(&label, key);
        }
        None => held.release(&label),
    }
    let title = bind(&app, window.label(), chat, session);
    if let (Some(prompt), Ok(mut prompts)) = (prompt, app.state::<Windows>().prompts.lock()) {
        prompts.insert(label.clone(), prompt);
    }
    window
        .set_title(&title)
        .map_err(|error| UiError::invalid(error.to_string()))?;
    window
        .navigate(page_address("index.html"))
        .map_err(|error| UiError::invalid(error.to_string()))
}

/// The prompt the session in `window` is to be sent first, once: none after
/// it was taken, or when none was chosen.
#[tauri::command]
pub fn first_prompt<R: Runtime>(app: AppHandle<R>, window: tauri::Window<R>) -> Option<Vec<Value>> {
    app.state::<Windows>()
        .prompts
        .lock()
        .ok()?
        .remove(window.label())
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

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn the_chat_s_page_is_served_from_the_root() {
        let response = respond("/");
        assert_eq!(response.status(), 200);
        assert_eq!(
            response.headers()["Content-Type"],
            "text/html; charset=utf-8"
        );
    }

    #[test]
    fn a_file_the_pages_lack_is_not_found() {
        assert_eq!(respond("/nothing-here.js").status(), 404);
    }

    #[test]
    fn only_an_image_at_an_absolute_path_is_served_as_a_local_image() {
        let path = format!("{}relative.png", adroit_chat::images::LOCAL_IMAGE_PATH);
        assert_eq!(respond(&path).status(), 403);
    }

    #[test]
    fn the_agents_offered_are_named_by_id_kind_and_label() {
        let start: crate::set_up::Start = serde_json::from_value(json!({ "agents": [
            { "id": "work", "kind": "claude", "name": "Claude (work)" },
            { "id": "pi", "kind": "pi", "model": "m" }
        ] }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(offered_agents(&start, |_| false)).unwrap(),
            json!([
                { "id": "work", "name": "Claude (work)", "kind": "claude", "label": "Claude (work)" },
                { "id": "pi", "name": null, "kind": "pi", "label": "Pi" }
            ])
        );
    }

    #[test]
    fn a_recent_folder_is_offered_with_its_agent_and_when_it_was_used() {
        let recent = crate::set_up::recent::Recent::new("/w", "work", 1_765_000_000);
        assert_eq!(
            serde_json::to_value(RecentFolder::from(recent)).unwrap(),
            json!({ "path": "/w", "agent": "work", "usedAt": "2025-12-06T05:46:40Z" })
        );
    }

    #[test]
    fn the_session_last_active_is_the_one_updated_last_else_the_first_listed() {
        let past = |id: &str, at: Option<&str>| PastSession {
            id: id.into(),
            title: None,
            updated_at: at.map(Into::into),
        };
        let listed = [
            past("a", Some("2026-12-01T00:00:00Z")),
            past("b", None),
            past("c", Some("2026-12-03T09:00:00+09:00")),
        ];
        assert_eq!(last_active(&listed).map(|s| s.id.as_str()), Some("c"));
        let undated = [past("x", None), past("y", None)];
        assert_eq!(last_active(&undated).map(|s| s.id.as_str()), Some("x"));
        assert!(last_active(&[]).is_none());
    }

    #[test]
    fn a_recent_folder_is_offered_once_and_only_while_it_is_there() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("a")).unwrap();
        let at = |path: PathBuf| crate::set_up::recent::Recent::new(path, "work", 1);
        let offered = offered_recent(vec![
            at(dir.path().join("a")),
            at(dir.path().join("gone")),
            at(dir.path().join("a/../a")),
        ]);
        let paths: Vec<_> = offered.iter().map(|folder| folder.path.clone()).collect();
        assert_eq!(paths, [dir.path().join("a")]);
    }
}
