//! The app's windows: each holds one session, or the start form that starts
//! one in it.

use std::borrow::Cow;
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use crate::set_up::folders::{Folder, Group, Source};
use adroit_chat::bridge::UiError;
use adroit_chat::{AgentSpec, Chat, PastSession};
use include_dir::{Dir, include_dir};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::cli::{self, Defaults};
use crate::held::{Held, Key};
use crate::start::{self, Choice};
use crate::{elsewhere, folders, link, menu, shared};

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
        crate::plugin::session_of(app, &self.focused_label()?)
    }

    /// What About says of the agent the window in front runs.
    pub fn focused_about(&self) -> Option<String> {
        let label = self.focused_label()?;
        self.about.lock().ok()?.get(&label).cloned()
    }
}

/// The form's defaults for a session of `agent` in `cwd`.
fn defaults_of(agent: &AgentSpec, cwd: PathBuf) -> Defaults {
    Defaults {
        agent: Some(agent.agent.id.clone()),
        cwd: Some(cwd),
        resume: None,
    }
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
        let default = |id: &str| agent.agent.defaults.get(id).cloned();
        let model = agent.model().or_else(|| default("model"));
        let mode = agent.permission_mode.clone().or_else(|| default("mode"));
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
/// recent one, and lists it under File › Open Recent.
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
/// [`open_chat`] does. A session to continue that may still be running
/// elsewhere opens the start form instead, filled in with it, for the user
/// to say how to continue it; until the agent has listed its sessions to
/// tell, no window opens.
pub fn open_from_command_line<R: Runtime>(
    app: &AppHandle<R>,
    agent: AgentSpec,
    cwd: PathBuf,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(session) = agent.resume.clone() else {
        return open_chat(app, agent, cwd, false);
    };
    if let Some(holder) = app.state::<Held>().holder(&key_of(&agent, &session)) {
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
/// `defaultAgent`; the home folder when no folder was given.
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
    let cwd = defaults.cwd.clone().or_else(dirs::home_dir);
    let problem = app
        .state::<Windows>()
        .problems
        .lock()
        .ok()
        .and_then(|mut problems| problems.remove(window.label()));
    json!({
        "problem": problem,
        "agent": agent,
        "cwd": cwd,
        "resume": defaults.resume,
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

/// The folders the settings' sources offer, a group per source; the recent
/// group's folders each with the agent and the time of the session that
/// started there.
#[tauri::command]
pub async fn folder_groups() -> Vec<Value> {
    tauri::async_runtime::spawn_blocking(|| {
        let start = shared::start();
        let recent = shared::recent_folders();
        let groups = crate::set_up::folders::offered(
            &start.folders,
            &recent,
            dirs::home_dir().as_deref(),
            crate::set_up::folders::COMMAND_TIME,
        );
        with_recent(groups, &recent)
    })
    .await
    .unwrap_or_default()
}

/// `groups` with the agent and the time `recent` has for each folder of the
/// recent group.
fn with_recent(groups: Vec<Group>, recent: &[crate::set_up::recent::Recent]) -> Vec<Value> {
    groups
        .into_iter()
        .map(|group| {
            let is_recent = group.source == Source::Recent;
            let mut shown = json!(group);
            if is_recent && let Some(folders) = shown["folders"].as_array_mut() {
                for folder in folders {
                    let Some(used) = recent.iter().find(|used| {
                        Some(used.cwd.as_path()) == folder["path"].as_str().map(Path::new)
                    }) else {
                        continue;
                    };
                    let used = RecentFolder::from(used.clone());
                    folder["agent"] = json!(used.agent);
                    folder["usedAt"] = json!(used.used_at);
                }
            }
            shown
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
    shared::recent_folders()
        .into_iter()
        .map(RecentFolder::from)
        .collect()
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
    agent: String,
    cwd: PathBuf,
) -> Result<ListedSessions, UiError> {
    let choice = Choice {
        agent,
        cwd,
        resume: None,
        fork: false,
    };
    let (agent, cwd) =
        start::chosen(choice, &shared::start(), Vec::new()).map_err(UiError::invalid)?;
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

/// Starts the session the form in `window` was filled in for, in that
/// window, and shows it there once the agent runs; why not, when it cannot
/// start, with the form left as it was to send again.
#[tauri::command]
pub async fn start_session<R: Runtime>(
    app: AppHandle<R>,
    window: WebviewWindow<R>,
    choice: Choice,
) -> Result<(), UiError> {
    let helper = app.state::<Windows>().helper.clone();
    let fork = choice.fork;
    let (agent, cwd) = start::chosen(choice, &shared::start(), helper).map_err(UiError::invalid)?;
    let label = window.label().to_string();
    // A copy is a session of its own, claimed by its id once it opens.
    if !fork && let Err(holder) = claim(&app, &label, &agent) {
        bring_forward(&app, &holder).map_err(|error| UiError::invalid(error.to_string()))?;
        return Err(UiError::invalid(HELD_ELSEWHERE));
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
        UiError::invalid(error.to_string())
    })?;
    if let Err(error) = chat.info().await {
        release();
        let _ = chat.close().await;
        return Err(error);
    }
    let title = bind(&app, window.label(), chat, session);
    window
        .set_title(&title)
        .map_err(|error| UiError::invalid(error.to_string()))?;
    window
        .navigate(page_address("index.html"))
        .map_err(|error| UiError::invalid(error.to_string()))
}

/// The folders the agent chosen in the start form (its id) has sessions
/// in, most recently used first, as a group; why it lists none in the
/// group's failure.
#[tauri::command]
pub async fn session_folders(agent: String) -> Group {
    let listed = match cli::spec_of(&shared::start(), &agent, None, Vec::new()) {
        Some(agent) => agent.session_folders().await.map_err(|error| error.message),
        None => Err(format!("no agent {agent}")),
    };
    sessions_group(listed)
}

/// The group of the folders an agent listed its sessions in.
fn sessions_group(listed: Result<Vec<adroit_chat::SessionFolder>, String>) -> Group {
    let (folders, failure) = match listed {
        Ok(folders) => (
            folders
                .into_iter()
                .map(|folder| Folder::at(folder.cwd))
                .collect(),
            None,
        ),
        Err(failure) => (Vec::new(), Some(failure)),
    };
    let group = Group {
        source: Source::Sessions,
        folders,
        failure,
    };
    crate::set_up::folders::distinct(vec![group])
        .pop()
        .expect("one group in, one out")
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
    fn the_recent_group_s_folders_carry_the_agent_and_time_of_their_session() {
        let recent = [crate::set_up::recent::Recent::new(
            "/w",
            "work",
            1_765_000_000,
        )];
        let groups = vec![
            Group {
                source: Source::Recent,
                folders: vec![
                    Folder::at(PathBuf::from("/w")),
                    Folder::at(PathBuf::from("/x")),
                ],
                failure: None,
            },
            Group {
                source: Source::Pinned,
                folders: vec![Folder::at(PathBuf::from("/w"))],
                failure: None,
            },
        ];
        let shown = with_recent(groups, &recent);
        assert_eq!(shown[0]["folders"][0]["agent"], "work");
        assert_eq!(shown[0]["folders"][0]["usedAt"], "2025-12-06T05:46:40Z");
        assert_eq!(shown[0]["folders"][1].get("agent"), None);
        assert_eq!(shown[1]["folders"][0].get("agent"), None);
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
    fn the_folders_an_agent_has_sessions_in_are_a_group_of_those_there() {
        let dir = tempfile::tempdir().unwrap();
        let listed = Ok(vec![
            adroit_chat::SessionFolder {
                cwd: dir.path().into(),
                updated_at: None,
            },
            adroit_chat::SessionFolder {
                cwd: "/no/such/folder".into(),
                updated_at: None,
            },
        ]);
        let group = serde_json::to_value(sessions_group(listed)).unwrap();
        assert_eq!(group["source"], json!({ "kind": "sessions" }));
        assert_eq!(group["folders"].as_array().unwrap().len(), 1);
        assert_eq!(group.get("failure"), None);
        let failed = serde_json::to_value(sessions_group(Err("no claude".into()))).unwrap();
        assert_eq!(
            failed,
            json!({ "source": { "kind": "sessions" }, "folders": [], "failure": "no claude" })
        );
    }
}
