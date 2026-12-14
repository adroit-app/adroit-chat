//! Prompts written in Neovim, `nvim --embed`, run beside the page's window:
//! [`Editors`] answers the page's requests, and tells what each editor draws
//! and how its text changed, for the host to relay to the page that opened
//! it.
//!
//! Neovim reads the user's own configuration under `NVIM_APPNAME`, after
//! defaults that suit a prompt. Offsets into the text are UTF-16 code units,
//! as the page counts them.

mod editor;
mod frame;
mod ui;

use std::collections::HashMap;
use std::ffi::OsString;
use std::sync::{Arc, Weak};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::process::Command;
use tokio::sync::{Mutex, mpsc};
use tokio::task::JoinHandle;

use crate::bridge::UiError;
use editor::{Editor, Start};
pub use frame::*;

/// A request the page makes of an editor, by its `op`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum Request {
    /// Opens an editor holding `text`, the caret at `caret` or at its end,
    /// `columns` cells wide and up to `rows` lines tall; one already open
    /// under the name is closed first.
    Open {
        editor: String,
        #[serde(default)]
        text: String,
        #[serde(default)]
        caret: Option<usize>,
        columns: u16,
        rows: u16,
        #[serde(default)]
        background: Option<Background>,
    },
    /// Types `keys`, in Neovim's key notation; refused over 4096 bytes.
    Keys { editor: String, keys: String },
    /// Puts `text` in as pasted, not read as keys.
    Paste { editor: String, text: String },
    Resize {
        editor: String,
        columns: u16,
        rows: u16,
    },
    /// Holds `text` in place of what it held, the caret at `caret` or at its
    /// end.
    Set {
        editor: String,
        text: String,
        #[serde(default)]
        caret: Option<usize>,
    },
    /// Replaces `from` to `to` with `text`, the caret after it.
    Replace {
        editor: String,
        from: usize,
        to: usize,
        text: String,
    },
    /// Draws `ranges` as mention tokens, in place of those drawn before.
    Marks { editor: String, ranges: Vec<Range> },
    /// Draws `text` faintly after the text, or nothing for `None`.
    Hint {
        editor: String,
        #[serde(default)]
        text: Option<String>,
    },
    Background {
        editor: String,
        background: Background,
    },
    /// Closes the editor, answering the text it held.
    Close { editor: String },
}

/// A range of the text, `from` up to `to`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Range {
    pub from: usize,
    pub to: usize,
}

impl Request {
    /// The request as the page sends it, `op` naming it; one this module
    /// does not serve is refused.
    pub fn parse(request: Value) -> Result<Self, UiError> {
        serde_json::from_value(request).map_err(|error| UiError::invalid(error.to_string()))
    }

    /// The editor the request is for.
    pub fn editor(&self) -> &str {
        match self {
            Self::Open { editor, .. }
            | Self::Keys { editor, .. }
            | Self::Paste { editor, .. }
            | Self::Resize { editor, .. }
            | Self::Set { editor, .. }
            | Self::Replace { editor, .. }
            | Self::Marks { editor, .. }
            | Self::Hint { editor, .. }
            | Self::Background { editor, .. }
            | Self::Close { editor } => editor,
        }
    }
}

/// What an editor tells the page that opened it, named by `notice`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "notice", rename_all = "snake_case")]
pub enum Notice {
    /// What the editor shows now.
    Draw {
        editor: String,
        #[serde(flatten)]
        frame: Frame,
    },
    /// The text, the caret or the selection changed, or whether the user is
    /// inserting.
    Changed {
        editor: String,
        #[serde(flatten)]
        state: State,
    },
    /// Neovim ended on its own, as `:q` ends it, and the editor is gone.
    Closed { editor: String },
}

impl Notice {
    /// The editor the notice is from.
    pub fn editor(&self) -> &str {
        match self {
            Self::Draw { editor, .. } | Self::Changed { editor, .. } | Self::Closed { editor } => {
                editor
            }
        }
    }
}

/// The text an editor holds, the caret in it, the other end of the selection
/// from the caret, and whether the user is inserting text there now, as in
/// Neovim's insert mode. With nothing selected, the anchor is the caret.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct State {
    pub text: String,
    pub caret: usize,
    pub anchor: usize,
    pub inserting: bool,
}

/// How Neovim is started.
#[derive(Clone, Debug)]
pub struct Options {
    /// The program, `nvim` on the `PATH` unless the host names another.
    pub program: OsString,
    /// `NVIM_APPNAME`: where the user's configuration for prompts lives.
    pub app_name: OsString,
    /// Variables set for Neovim besides `NVIM_APPNAME`.
    pub env: Vec<(OsString, OsString)>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            program: "nvim".into(),
            app_name: "adroit-chat-prompt".into(),
            env: Vec::new(),
        }
    }
}

impl Options {
    fn command(&self) -> Command {
        let mut command = Command::new(&self.program);
        command
            .env("NVIM_APPNAME", &self.app_name)
            .envs(self.env.iter().map(|(name, value)| (name, value)));
        command
    }
}

/// The editors open, by the names the page gave them.
pub struct Editors {
    options: std::sync::Mutex<Options>,
    open: Arc<Mutex<Open>>,
    notices: mpsc::UnboundedSender<Notice>,
}

impl Editors {
    /// No editor yet; what they tell comes out of the receiver, each notice
    /// with the editor it is from.
    pub fn new(options: Options) -> (Self, mpsc::UnboundedReceiver<Notice>) {
        let (notices, receiver) = mpsc::unbounded_channel();
        let editors = Self {
            options: std::sync::Mutex::new(options),
            open: Arc::default(),
            notices,
        };
        (editors, receiver)
    }

    /// Answers `request` as the page reads the answer.
    pub async fn ask(&self, request: Request) -> Result<Value, UiError> {
        match request {
            Request::Open {
                editor,
                text,
                caret,
                columns,
                rows,
                background,
            } => {
                self.close(&editor).await;
                let start = Start {
                    editor: &editor,
                    caret: caret.map(|caret| byte_offset(&text, caret)),
                    text: &text,
                    columns,
                    rows,
                    background,
                };
                let (opened, ended) = Editor::start(self.command(), start, self.notices.clone())
                    .await
                    .map_err(|error| UiError::invalid(format!("Neovim did not open: {error}")))?;
                let opened = Arc::new(opened);
                tokio::spawn(tell_closed(
                    Arc::downgrade(&self.open),
                    editor.clone(),
                    Arc::downgrade(&opened),
                    ended,
                    self.notices.clone(),
                ));
                if let Some(before) = self.open.lock().await.insert(editor, opened) {
                    before.silence();
                }
                Ok(Value::Null)
            }
            Request::Keys { editor, keys } => done(self.editor(&editor).await?.keys(&keys).await),
            Request::Paste { editor, text } => done(self.editor(&editor).await?.paste(&text).await),
            Request::Resize {
                editor,
                columns,
                rows,
            } => done(self.editor(&editor).await?.resize(columns, rows).await),
            Request::Set {
                editor,
                text,
                caret,
            } => {
                let caret = caret.map(|caret| byte_offset(&text, caret));
                done(self.editor(&editor).await?.set(&text, caret).await)
            }
            Request::Replace {
                editor,
                from,
                to,
                text,
            } => done(self.editor(&editor).await?.replace(from, to, &text).await),
            Request::Marks { editor, ranges } => {
                let ranges: Vec<_> = ranges.iter().map(|range| (range.from, range.to)).collect();
                done(self.editor(&editor).await?.marks(&ranges).await)
            }
            Request::Hint { editor, text } => {
                done(self.editor(&editor).await?.hint(text.as_deref()).await)
            }
            Request::Background { editor, background } => {
                done(self.editor(&editor).await?.background(background).await)
            }
            Request::Close { editor } => {
                let open = self.editor(&editor).await?;
                let text = open.text().await.map_err(failed)?;
                self.close(&editor).await;
                Ok(serde_json::json!({ "text": text }))
            }
        }
    }

    /// Starts the editors opened from now on as `options` says; those open
    /// already keep theirs.
    pub fn set_options(&self, options: Options) {
        if let Ok(mut current) = self.options.lock() {
            *current = options;
        }
    }

    fn command(&self) -> Command {
        match self.options.lock() {
            Ok(options) => options.command(),
            Err(poisoned) => poisoned.into_inner().command(),
        }
    }

    async fn editor(&self, name: &str) -> Result<Arc<Editor>, UiError> {
        self.open
            .lock()
            .await
            .get(name)
            .cloned()
            .ok_or_else(|| UiError::invalid(format!("no editor is open as {name}")))
    }

    async fn close(&self, name: &str) {
        if let Some(editor) = self.open.lock().await.remove(name) {
            tracing::debug!(editor = name, "closing an editor");
            editor.silence();
        }
    }
}

type Open = HashMap<String, Arc<Editor>>;

/// Once `ended`, tells `closed` for `editor` if it is still open under
/// `name`: one the host closed or opened another in place of is gone from
/// `open` by then, and tells nothing.
async fn tell_closed(
    open: Weak<Mutex<Open>>,
    name: String,
    editor: Weak<Editor>,
    ended: JoinHandle<()>,
    notices: mpsc::UnboundedSender<Notice>,
) {
    let _ = ended.await;
    // The editors themselves are gone, and every editor with them.
    let Some(open) = open.upgrade() else {
        return;
    };
    let gone = {
        let mut open = open.lock().await;
        let still = open
            .get(&name)
            .is_some_and(|now| std::ptr::eq(Arc::as_ptr(now), editor.as_ptr()));
        if !still {
            return;
        }
        open.remove(&name)
    };
    if let Some(gone) = gone {
        tracing::debug!(editor = name, "Neovim ended on its own");
        gone.silence();
        let _ = notices.send(Notice::Closed { editor: name });
    }
}

fn done(result: Result<(), editor::Error>) -> Result<Value, UiError> {
    result.map(|()| Value::Null).map_err(failed)
}

fn failed(error: editor::Error) -> UiError {
    UiError::invalid(error.to_string())
}

/// The UTF-16 code units in the first `byte` bytes of `text`; a byte inside
/// a character counts as the end of it.
fn utf16_offset(text: &str, byte: usize) -> usize {
    text.char_indices()
        .take_while(|(at, _)| *at < byte)
        .map(|(_, c)| c.len_utf16())
        .sum()
}

/// The bytes in the first `unit` UTF-16 code units of `text`; a unit inside
/// a character counts as the end of it.
fn byte_offset(text: &str, unit: usize) -> usize {
    let mut units = 0;
    for (at, c) in text.char_indices() {
        if units >= unit {
            return at;
        }
        units += c.len_utf16();
    }
    text.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use serde_json::json;

    #[test]
    fn the_page_opens_an_editor_holding_its_draft() {
        let request = Request::parse(json!({
            "op": "open", "editor": "e1", "text": "draft", "caret": 2,
            "columns": 80, "rows": 10, "background": "light"
        }))
        .unwrap();
        assert_eq!(
            request,
            Request::Open {
                editor: "e1".into(),
                text: "draft".into(),
                caret: Some(2),
                columns: 80,
                rows: 10,
                background: Some(Background::Light),
            }
        );
        assert_eq!(request.editor(), "e1");
    }

    #[test]
    fn an_editor_opens_empty_with_no_caret_or_background_said() {
        let request =
            Request::parse(json!({ "op": "open", "editor": "e1", "columns": 80, "rows": 3 }))
                .unwrap();
        assert_eq!(
            request,
            Request::Open {
                editor: "e1".into(),
                text: String::new(),
                caret: None,
                columns: 80,
                rows: 3,
                background: None,
            }
        );
    }

    #[test]
    fn the_page_edits_and_marks_the_text_by_utf16_ranges() {
        assert_eq!(
            Request::parse(
                json!({ "op": "replace", "editor": "e1", "from": 3, "to": 6, "text": "@a.ts" })
            )
            .unwrap(),
            Request::Replace {
                editor: "e1".into(),
                from: 3,
                to: 6,
                text: "@a.ts".into(),
            }
        );
        assert_eq!(
            Request::parse(
                json!({ "op": "marks", "editor": "e1", "ranges": [{ "from": 0, "to": 2 }] })
            )
            .unwrap(),
            Request::Marks {
                editor: "e1".into(),
                ranges: vec![Range { from: 0, to: 2 }],
            }
        );
    }

    #[test]
    fn a_hint_of_null_clears_it() {
        assert_eq!(
            Request::parse(json!({ "op": "hint", "editor": "e1", "text": null })).unwrap(),
            Request::Hint {
                editor: "e1".into(),
                text: None,
            }
        );
        assert_eq!(
            Request::parse(json!({ "op": "hint", "editor": "e1", "text": "ix it" })).unwrap(),
            Request::Hint {
                editor: "e1".into(),
                text: Some("ix it".into()),
            }
        );
    }

    #[test]
    fn every_other_request_names_its_editor() {
        for request in [
            json!({ "op": "keys", "editor": "e1", "keys": "<CR>" }),
            json!({ "op": "paste", "editor": "e1", "text": "x" }),
            json!({ "op": "resize", "editor": "e1", "columns": 1, "rows": 1 }),
            json!({ "op": "set", "editor": "e1", "text": "x" }),
            json!({ "op": "background", "editor": "e1", "background": "dark" }),
            json!({ "op": "close", "editor": "e1" }),
        ] {
            assert_eq!(
                Request::parse(request.clone()).unwrap().editor(),
                "e1",
                "{request}"
            );
        }
    }

    #[test]
    fn a_request_this_module_does_not_serve_is_refused() {
        assert!(Request::parse(json!({ "op": "offer", "editor": "e1" })).is_err());
        assert!(Request::parse(json!({ "op": "text", "editor": "e1" })).is_err());
        assert!(Request::parse(json!({ "editor": "e1" })).is_err());
    }

    #[test]
    fn a_changed_notice_carries_its_editor_and_the_state_beside_each_other() {
        let notice = Notice::Changed {
            editor: "e1".into(),
            state: State {
                text: "日本".into(),
                caret: 2,
                anchor: 0,
                inserting: true,
            },
        };
        assert_eq!(
            serde_json::to_value(&notice).unwrap(),
            json!({ "notice": "changed", "editor": "e1", "text": "日本", "caret": 2, "anchor": 0, "inserting": true })
        );
        assert_eq!(notice.editor(), "e1");
    }

    #[test]
    fn a_closed_notice_carries_its_editor_alone() {
        let notice = Notice::Closed {
            editor: "e1".into(),
        };
        assert_eq!(
            serde_json::to_value(&notice).unwrap(),
            json!({ "notice": "closed", "editor": "e1" })
        );
        assert_eq!(notice.editor(), "e1");
    }

    #[test]
    fn a_draw_notice_carries_its_editor_and_the_frame_beside_each_other() {
        let notice = Notice::Draw {
            editor: "e1".into(),
            frame: Frame {
                lines: vec![FrameLine {
                    text: "hi".into(),
                    cells: vec!["h".into(), "i".into()],
                    runs: Vec::new(),
                }],
                cursor: Some(Place { line: 0, column: 2 }),
                mode: Mode::Insert,
                ..Frame::default()
            },
        };
        assert_eq!(
            serde_json::to_value(&notice).unwrap(),
            json!({
                "notice": "draw", "editor": "e1",
                "lines": [{ "text": "hi", "cells": ["h", "i"] }],
                "cursor": { "line": 0, "column": 2 },
                "mode": "insert",
                "popup": null, "cmdline": null, "message": null,
            })
        );
    }

    #[test]
    fn a_byte_offset_is_told_in_utf16_code_units() {
        let text = "a日😀b";
        for (byte, unit) in [(0, 0), (1, 1), (4, 2), (8, 4), (9, 5), (99, 5)] {
            assert_eq!(utf16_offset(text, byte), unit, "byte {byte}");
        }
    }

    #[test]
    fn a_utf16_offset_is_read_as_bytes() {
        let text = "a日😀b";
        for (unit, byte) in [(0, 0), (1, 1), (2, 4), (4, 8), (5, 9), (99, 9)] {
            assert_eq!(byte_offset(text, unit), byte, "unit {unit}");
        }
    }

    #[test]
    fn a_utf16_offset_inside_a_character_counts_as_its_end() {
        assert_eq!(byte_offset("😀b", 1), 4);
    }
}
