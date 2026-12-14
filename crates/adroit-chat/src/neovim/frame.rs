//! What an editor draws, as the page reads it in a `draw` notice.

use serde::{Deserialize, Serialize};

/// Everything an editor shows now.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub lines: Vec<FrameLine>,
    pub cursor: Option<Place>,
    pub mode: Mode,
    pub popup: Option<Popup>,
    pub cmdline: Option<Cmdline>,
    /// What Neovim says, or asks, last; `None` once it is cleared.
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct FrameLine {
    pub text: String,
    /// The text of each cell, as Neovim filled them: the second cell of a
    /// character two cells wide is empty.
    #[serde(default)]
    pub cells: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub runs: Vec<Run>,
}

/// Columns `from` up to `to`, counted in cells, drawn in `style`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Run {
    pub from: u16,
    pub to: u16,
    pub style: Style,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Style {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fg: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bg: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sp: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub underline: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub undercurl: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub strikethrough: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub reverse: bool,
}

fn is_false(value: &bool) -> bool {
    !value
}

/// A line and a column, counted from 0, the column in cells.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    pub line: u16,
    pub column: u16,
}

/// Whether the page's window is drawn light or dark, for Neovim to colour
/// its text to be read on it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Background {
    Light,
    Dark,
}

impl Background {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    #[default]
    Normal,
    Insert,
    Visual,
    Replace,
    Cmdline,
    Operator,
}

/// Neovim's completion menu.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Popup {
    pub items: Vec<PopupItem>,
    /// `-1` when no item is.
    pub selected: i32,
    pub line: u16,
    pub column: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PopupItem {
    pub word: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub menu: String,
}

/// The command line being typed.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Cmdline {
    pub text: String,
    /// The cursor, in characters of `text`.
    pub cursor: u16,
}

#[cfg(test)]
mod tests {
    use pretty_assertions::assert_eq;
    use serde_json::json;

    use super::*;

    #[test]
    fn a_frame_reads_as_the_page_reads_it() {
        let frame: Frame = serde_json::from_value(json!({
            "lines": [{"text": "Fix the 日本語 title", "runs": [{"from": 4, "to": 7, "style": {"fg": "#c0caf5", "bold": true}}]}],
            "cursor": {"line": 0, "column": 4},
            "mode": "insert",
            "popup": {"items": [{"word": "title", "kind": "", "menu": ""}], "selected": 0, "line": 0, "column": 15},
            "cmdline": {"text": ":w", "cursor": 2}
        }))
        .unwrap();
        assert_eq!(frame.mode, Mode::Insert);
        assert!(frame.lines[0].runs[0].style.bold);
        assert_eq!(frame.cursor, Some(Place { line: 0, column: 4 }));
    }

    #[test]
    fn a_plain_style_leaves_out_what_it_does_not_set() {
        let style = Style {
            fg: Some("#ffffff".into()),
            ..Style::default()
        };
        assert_eq!(
            serde_json::to_value(style).unwrap(),
            json!({"fg": "#ffffff"})
        );
    }
}
