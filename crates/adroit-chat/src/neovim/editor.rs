//! One embedded Neovim, attached as the UI of a page's prompt.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use nvim_rs::compat::tokio::Compat;
use nvim_rs::{Handler, Neovim, UiAttachOptions};
use rmpv::Value;
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use super::frame::Background;
use super::ui::Ui;
use super::{Notice, State, utf16_offset};

type Writer = Compat<ChildStdin>;

pub(crate) type Error = Box<dyn std::error::Error + Send + Sync>;

/// The most bytes of keys typed at once, well within what Neovim takes.
pub(crate) const KEYS_AT_ONCE: usize = 4096;

const PROMPT: &str = include_str!("prompt.lua");

const TEXT: &str = "return require('adroit_chat').text()";
const SET: &str = "require('adroit_chat').set(...)";
const REPLACE: &str = "require('adroit_chat').replace(...)";
const MARKS: &str = "require('adroit_chat').marks(...)";
const HINT: &str = "require('adroit_chat').hint(...)";
const BACKGROUND: &str = "require('adroit_chat').background(...)";

#[derive(Clone)]
struct Listener {
    editor: String,
    ui: Arc<Mutex<Ui>>,
    told: Arc<Mutex<Option<State>>>,
    open: Arc<AtomicBool>,
    notices: mpsc::UnboundedSender<Notice>,
}

impl Listener {
    fn send(&self, notice: Notice) {
        if self.open.load(Ordering::Acquire) {
            let _ = self.notices.send(notice);
        }
    }

    fn changed(&self, args: &[Value]) {
        let [text, caret, anchor, inserting, ..] = args else {
            return;
        };
        let (Some(text), Some(caret), Some(anchor)) =
            (text.as_str(), caret.as_u64(), anchor.as_u64())
        else {
            return;
        };
        let state = State {
            caret: utf16_offset(text, caret as usize),
            anchor: utf16_offset(text, anchor as usize),
            text: text.to_string(),
            inserting: inserting.as_bool().unwrap_or(false),
        };
        {
            let mut told = self.told.lock().expect("the state told is not poisoned");
            if told.as_ref() == Some(&state) {
                return;
            }
            *told = Some(state.clone());
        }
        self.send(Notice::Changed {
            editor: self.editor.clone(),
            state,
        });
    }
}

impl Handler for Listener {
    type Writer = Writer;

    async fn handle_notify(&self, name: String, args: Vec<Value>, _: Neovim<Writer>) {
        match name.as_str() {
            "redraw" => {
                let frame = {
                    let mut ui = self.ui.lock().expect("the UI is not poisoned");
                    ui.apply(&args).then(|| ui.frame())
                };
                if let Some(frame) = frame {
                    self.send(Notice::Draw {
                        editor: self.editor.clone(),
                        frame,
                    });
                }
            }
            "adroit_chat_height" => {
                let Some(lines) = args.first().and_then(Value::as_u64) else {
                    return;
                };
                let frame = {
                    let mut ui = self.ui.lock().expect("the UI is not poisoned");
                    ui.text_height(lines as usize).then(|| ui.frame())
                };
                if let Some(frame) = frame {
                    self.send(Notice::Draw {
                        editor: self.editor.clone(),
                        frame,
                    });
                }
            }
            "adroit_chat_changed" => self.changed(&args),
            _ => {}
        }
    }
}

/// How an editor starts.
pub(crate) struct Start<'a> {
    pub editor: &'a str,
    pub text: &'a str,
    /// Bytes into `text`; its end when unsaid.
    pub caret: Option<usize>,
    pub columns: u16,
    pub rows: u16,
    pub background: Option<Background>,
}

/// A Neovim attached as the UI of one prompt; dropped, Neovim is killed and
/// tells nothing more.
pub(crate) struct Editor {
    nvim: Neovim<Writer>,
    open: Arc<AtomicBool>,
    _child: Child,
}

impl Editor {
    /// Starts `command`, a Neovim to be embedded, as `start` says; what it
    /// draws and how its text changes goes to `notices`. The handle ends when
    /// Neovim does, whoever ended it.
    pub(crate) async fn start(
        mut command: Command,
        start: Start<'_>,
        notices: mpsc::UnboundedSender<Notice>,
    ) -> Result<(Self, JoinHandle<()>), Error> {
        let open = Arc::new(AtomicBool::new(true));
        let listener = Listener {
            editor: start.editor.to_string(),
            ui: Arc::default(),
            told: Arc::default(),
            open: open.clone(),
            notices,
        };
        command.arg("--embed").kill_on_drop(true);
        let (nvim, io, child) =
            nvim_rs::create::tokio::new_child_cmd(&mut command, listener).await?;
        let ended = tokio::spawn(async move {
            if let Ok(Err(error)) = io.await {
                tracing::debug!(%error, "Neovim's session ended");
            }
        });
        let editor = Self {
            nvim,
            open,
            _child: child,
        };
        // Run before the UI attaches, which `--embed` waits for to read the
        // user's configuration: the configuration comes after and may change
        // any of it. The text goes in before too, so that the page is never
        // told of the empty buffer Neovim starts with.
        let channel = editor
            .nvim
            .get_api_info()
            .await?
            .first()
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let background = start
            .background
            .map_or(Value::Nil, |background| Value::from(background.as_str()));
        editor
            .nvim
            .exec_lua(PROMPT, vec![Value::from(channel), background])
            .await?;
        editor.set(start.text, start.caret).await?;
        let mut options = UiAttachOptions::new();
        options
            .set_rgb(true)
            .set_linegrid_external(true)
            .set_popupmenu_external(true)
            .set_cmdline_external(true)
            .set_messages_external(true);
        editor
            .nvim
            .ui_attach(start.columns.into(), start.rows.max(1).into(), &options)
            .await?;
        Ok((editor, ended))
    }

    /// Types `keys`, in Vim's key notation.
    pub(crate) async fn keys(&self, keys: &str) -> Result<(), Error> {
        // Neovim takes no more than its input buffer holds, typing what it
        // took, and does not take the rest later while it is asked again;
        // keys beyond what it surely takes are refused before any is typed.
        if keys.len() > KEYS_AT_ONCE {
            return Err(format!(
                "{} bytes of keys are more than {KEYS_AT_ONCE} at once; paste text that long",
                keys.len()
            )
            .into());
        }
        self.nvim.input(keys).await?;
        Ok(())
    }

    /// Puts `text` in as pasted: as it is, not read as keys.
    pub(crate) async fn paste(&self, text: &str) -> Result<(), Error> {
        self.nvim.paste(text, true, -1).await?;
        Ok(())
    }

    pub(crate) async fn resize(&self, columns: u16, rows: u16) -> Result<(), Error> {
        self.nvim
            .ui_try_resize(columns.into(), rows.max(1).into())
            .await?;
        Ok(())
    }

    pub(crate) async fn text(&self) -> Result<String, Error> {
        let text = self.nvim.exec_lua(TEXT, vec![]).await?;
        Ok(text.as_str().unwrap_or_default().to_string())
    }

    /// Holds `text`, the caret `caret` bytes into it or at its end.
    pub(crate) async fn set(&self, text: &str, caret: Option<usize>) -> Result<(), Error> {
        let caret = caret.map_or(Value::Nil, |caret| Value::from(caret as u64));
        self.nvim
            .exec_lua(SET, vec![Value::from(text), caret])
            .await?;
        Ok(())
    }

    /// Replaces `from` to `to`, in UTF-16 code units, with `text`. They are
    /// read against the text Neovim holds when it replaces them, which the
    /// user may have changed since the page last heard of it.
    pub(crate) async fn replace(&self, from: usize, to: usize, text: &str) -> Result<(), Error> {
        self.nvim
            .exec_lua(
                REPLACE,
                vec![
                    Value::from(from as u64),
                    Value::from(to as u64),
                    Value::from(text),
                ],
            )
            .await?;
        Ok(())
    }

    /// Draws `ranges`, in UTF-16 code units, as tokens.
    pub(crate) async fn marks(&self, ranges: &[(usize, usize)]) -> Result<(), Error> {
        let ranges = ranges
            .iter()
            .map(|&(from, to)| Value::Array(vec![Value::from(from as u64), Value::from(to as u64)]))
            .collect();
        self.nvim
            .exec_lua(MARKS, vec![Value::Array(ranges)])
            .await?;
        Ok(())
    }

    pub(crate) async fn hint(&self, text: Option<&str>) -> Result<(), Error> {
        self.nvim
            .exec_lua(HINT, vec![text.map_or(Value::Nil, Value::from)])
            .await?;
        Ok(())
    }

    pub(crate) async fn background(&self, background: Background) -> Result<(), Error> {
        self.nvim
            .exec_lua(BACKGROUND, vec![Value::from(background.as_str())])
            .await?;
        Ok(())
    }

    /// Tells nothing more, though a request may still hold it.
    pub(crate) fn silence(&self) {
        self.open.store(false, Ordering::Release);
    }
}

impl Drop for Editor {
    fn drop(&mut self) {
        self.silence();
    }
}
