//! The user's settings: `settings.toml` in the app's configuration
//! directory, passed to the Chat's page as they are, with the folder
//! sources and the default agent the start form takes.

use std::path::Path;

use serde::Serialize;
use serde_json::{Value, json};

use crate::files;
use crate::set_up::folders::Folders;

/// The settings file's name in the app's configuration directory.
pub const FILE: &str = "settings.toml";

/// The settings in `text`: a TOML document. One that is not is an error,
/// and the defaults hold.
pub fn parse(text: &str) -> Result<Value, String> {
    files::parse(text)
}

/// The settings that apply at `path`, each problem warned of on the terminal.
pub fn read(path: &Path) -> Value {
    let loaded = load(path);
    for problem in &loaded.problems {
        tracing::warn!(path = %path.display(), at = %problem.path, message = %problem.message, "ignored a setting");
    }
    loaded.settings
}

/// The JSON Schema of `settings.toml`, which the file names on its first line.
pub const SCHEMA: &str = include_str!("../settings.schema.json");

/// Where editors find [`SCHEMA`].
pub const SCHEMA_URL: &str = "https://raw.githubusercontent.com/adroit-app/adroit-chat/main/crates/adroit-chat-app/settings.schema.json";

/// A value in the settings that does not hold: where (a JSON Pointer, ""
/// for the whole file) and what is wrong with it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Problem {
    pub path: String,
    pub message: String,
}

/// The settings as the file holds them and as they apply.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Loaded {
    /// The file as it is written; empty without one.
    pub file: Value,
    /// What applies: the file without the settings that have problems, which
    /// take their defaults.
    pub settings: Value,
    pub problems: Vec<Problem>,
    /// The file could be read as settings at all; one that could not is
    /// never written over.
    pub readable: bool,
}

/// What does not hold in `settings`: against [`SCHEMA`], and the values
/// the schema takes that the app still cannot read, such as a count
/// written as `20.0`, each where it is.
pub fn check(settings: &Value) -> Vec<Problem> {
    let schema: Value = serde_json::from_str(SCHEMA).expect("the schema is JSON");
    let validator = jsonschema::validator_for(&schema).expect("the schema is valid");
    let mut problems: Vec<Problem> = validator
        .iter_errors(settings)
        .map(|error| Problem {
            path: error.instance_path().to_string(),
            message: error.to_string(),
        })
        .collect();
    let folders = settings["folders"].as_object().into_iter().flatten();
    let unread: Vec<Problem> = folders
        .filter_map(|(key, value)| {
            serde_json::from_value::<Folders>(json!({ key: value }))
                .err()
                .map(|error| Problem {
                    path: format!("/folders/{key}"),
                    message: error.to_string(),
                })
        })
        .filter(|unread| {
            !problems.iter().any(|known| {
                known.path == unread.path || known.path.starts_with(&format!("{}/", unread.path))
            })
        })
        .collect();
    problems.extend(unread);
    problems
}

/// Where a problem at `pointer` is cut off: the folder source it is in, or
/// else the setting at the top.
fn cut(pointer: &str) -> Vec<String> {
    let parts: Vec<String> = pointer
        .trim_start_matches('/')
        .split('/')
        .filter(|part| !part.is_empty())
        .map(|part| part.replace("~1", "/").replace("~0", "~"))
        .collect();
    let depth = if parts.first().is_some_and(|part| part == "folders") {
        2
    } else {
        1
    };
    parts.into_iter().take(depth).collect()
}

/// `settings` without what `problems` are in.
fn applied(settings: &Value, problems: &[Problem]) -> Value {
    let mut settings = settings.clone();
    for cut in problems.iter().map(|p| cut(&p.path)) {
        match cut.as_slice() {
            [key] => {
                settings.as_object_mut().map(|object| object.remove(key));
            }
            [object, key] => {
                // `get_mut`, not indexing: indexing a missing key writes a null there.
                settings
                    .get_mut(object)
                    .and_then(Value::as_object_mut)
                    .map(|object| object.remove(key));
            }
            _ => {}
        }
    }
    settings
}

/// The settings at `path`, checked: no file is no settings; a file that is
/// not TOML is one problem, and none of it applies.
pub fn load(path: &Path) -> Loaded {
    let unreadable = |message: String| Loaded {
        file: json!({}),
        settings: json!({}),
        problems: vec![Problem {
            path: String::new(),
            message,
        }],
        readable: false,
    };
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Loaded {
                file: json!({}),
                settings: json!({}),
                problems: Vec::new(),
                readable: true,
            };
        }
        Err(error) => return unreadable(error.to_string()),
    };
    match parse(&text) {
        Ok(file) => {
            let problems = check(&file);
            Loaded {
                settings: applied(&file, &problems),
                file,
                problems,
                readable: true,
            }
        }
        Err(message) => unreadable(message),
    }
}

/// Writes `settings` to `path` when they hold; the problems, and nothing
/// written, when they do not or when the file there could not be read:
/// that file is the user's to mend, not to be written over.
pub fn save(path: &Path, settings: Value) -> Result<Loaded, Vec<Problem>> {
    let there = load(path);
    if !there.readable {
        return Err(there.problems);
    }
    let problems = check(&settings);
    if !problems.is_empty() {
        return Err(problems);
    }
    write(path, &settings).map_err(|error| {
        vec![Problem {
            path: String::new(),
            message: error.to_string(),
        }]
    })?;
    Ok(load(path))
}

/// Writes `settings` to `path` over the file there, keeping its comments
/// and how the settings left as they were are written, making its folder
/// when there is none.
pub fn write(path: &Path, settings: &Value) -> std::io::Result<()> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };
    let written =
        files::written(text.as_deref(), settings, SCHEMA_URL).map_err(std::io::Error::other)?;
    files::write(path, &written)
}

/// A step of the View menu's zoom.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Zoom {
    In,
    Out,
    Reset,
}

/// The smallest and largest font scale zooming reaches.
const SCALES: (f64, f64) = (0.5, 2.0);

/// The font scale `zoom` makes of `scale`: a tenth larger or smaller, on the
/// tenths between half and double the designed size, or the designed size.
pub fn zoomed(scale: f64, zoom: Zoom) -> f64 {
    let tenths = scale * 10.0;
    // A scale written by hand between two steps goes to the next one.
    let next = match zoom {
        Zoom::In => (tenths + 1e-9).floor() + 1.0,
        Zoom::Out => (tenths - 1e-9).ceil() - 1.0,
        Zoom::Reset => 10.0,
    };
    (next / 10.0).clamp(SCALES.0, SCALES.1)
}

/// The font scale `settings` hold: 1 when they hold none.
pub fn font_scale(settings: &Value) -> f64 {
    settings["fontScale"]
        .as_f64()
        .filter(|scale| *scale > 0.0)
        .unwrap_or(1.0)
}

/// `settings` with `scale` as their font scale; the designed size, 1, is not written.
pub fn with_font_scale(mut settings: Value, scale: f64) -> Value {
    if let Some(object) = settings.as_object_mut() {
        if (scale - 1.0).abs() < f64::EPSILON {
            object.remove("fontScale");
        } else {
            object.insert("fontScale".into(), json!(scale));
        }
    }
    settings
}

/// How Neovim is started for a prompt, as `settings` name it: the crate's
/// defaults for what they leave out.
pub fn neovim_options(settings: &Value) -> adroit_chat::neovim::Options {
    let mut options = adroit_chat::neovim::Options::default();
    let neovim = &settings["prompt"]["neovim"];
    if let Some(program) = neovim["program"].as_str() {
        options.program = program.into();
    }
    if let Some(app_name) = neovim["appName"].as_str() {
        options.app_name = app_name.into();
    }
    options
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn written(text: &str) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        std::fs::write(&path, text).unwrap();
        (dir, path)
    }

    #[test]
    fn neovim_starts_as_the_crate_starts_it_unless_the_settings_say_otherwise() {
        let defaults = adroit_chat::neovim::Options::default();

        let options = neovim_options(&json!({}));

        assert_eq!(
            (options.program, options.app_name),
            (defaults.program, defaults.app_name)
        );
    }

    #[test]
    fn neovim_starts_as_the_settings_name_it() {
        let options = neovim_options(&json!({
            "prompt": { "neovim": { "program": "/opt/nvim/bin/nvim", "appName": "mine" } }
        }));

        assert_eq!(
            (options.program, options.app_name),
            ("/opt/nvim/bin/nvim".into(), "mine".into())
        );
    }

    #[test]
    fn a_prompt_section_the_schema_takes_has_no_problems() {
        let settings = json!({
            "prompt": { "editor": "neovim", "neovim": { "program": "nvim", "appName": "p" } }
        });

        assert!(check(&settings).is_empty());
    }

    #[test]
    fn a_prompt_editor_the_schema_does_not_know_is_a_problem() {
        let problems = check(&json!({ "prompt": { "editor": "emacs" } }));

        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].path, "/prompt/editor");
    }

    #[test]
    fn a_keymap_is_read_as_it_is_written() {
        let settings = parse("[keymap]\nsend = [\"Enter\"]\n").unwrap();
        assert_eq!(settings["keymap"]["send"], json!(["Enter"]));
    }

    #[test]
    fn settings_that_are_not_toml_are_refused() {
        assert!(parse("[]").is_err());
        assert!(parse("theme = ").is_err());
    }

    #[test]
    fn no_file_is_no_settings() {
        let dir = std::env::temp_dir().join("adroit-chat-no-settings-here");
        assert_eq!(read(&dir.join(FILE)), json!({}));
    }

    #[test]
    fn zooming_in_and_out_moves_by_a_tenth() {
        assert_eq!(zoomed(1.0, Zoom::In), 1.1);
        assert_eq!(zoomed(1.0, Zoom::Out), 0.9);
        assert_eq!(zoomed(1.3, Zoom::Reset), 1.0);
    }

    #[test]
    fn zoom_stops_at_half_and_double() {
        assert_eq!(zoomed(2.0, Zoom::In), 2.0);
        assert_eq!(zoomed(0.5, Zoom::Out), 0.5);
        assert_eq!(zoomed(7.0, Zoom::Out), 2.0);
    }

    #[test]
    fn a_scale_between_steps_lands_on_the_next_step() {
        assert_eq!(zoomed(1.25, Zoom::In), 1.3);
        assert_eq!(zoomed(1.25, Zoom::Out), 1.2);
    }

    #[test]
    fn the_font_scale_is_one_unless_the_settings_say_otherwise() {
        assert_eq!(font_scale(&json!({})), 1.0);
        assert_eq!(font_scale(&json!({ "fontScale": 1.5 })), 1.5);
        assert_eq!(font_scale(&json!({ "fontScale": "big" })), 1.0);
    }

    #[test]
    fn a_font_scale_is_written_beside_the_other_settings_and_one_takes_it_out() {
        let settings = json!({ "foldThinking": true });
        let scaled = with_font_scale(settings, 1.2);
        assert_eq!(scaled, json!({ "foldThinking": true, "fontScale": 1.2 }));
        assert_eq!(
            with_font_scale(scaled, 1.0),
            json!({ "foldThinking": true })
        );
    }

    #[test]
    fn settings_written_are_read_back_as_they_were() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join(FILE);
        let settings = json!({ "fontScale": 1.2, "keymap": { "send": ["Enter"] } });
        write(&path, &settings).unwrap();
        assert_eq!(read(&path), settings);
    }

    #[test]
    fn a_save_keeps_the_comments_and_the_settings_left_as_they_were_written() {
        let (_dir, path) = written(
            "# Mine.\ntheme = 'dark' # at night\nfontScale = 1.2\n\n[markdown]\n# Off for now.\nmath   = false\n",
        );
        let mut settings = load(&path).file;
        settings["fontScale"] = json!(1.4);
        save(&path, settings).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(
            text.ends_with(
                "# Mine.\ntheme = 'dark' # at night\nfontScale = 1.4\n\n[markdown]\n# Off for now.\nmath   = false\n"
            ),
            "{text}"
        );
    }

    #[test]
    fn settings_the_schema_describes_have_no_problems() {
        let settings = json!({
            "theme": "dark",
            "fontScale": 1.2,
            "keymap": { "send": ["Mod+Enter"] },
            "markdown": { "math": true, "rawHtml": "filter" },
            "defaultAgent": "claude-work",
            "folders": {
                "recent": 10,
                "pinned": ["~/notebook"],
                "patterns": ["~/src/*/*"],
                "commands": [{ "name": "ghq", "run": ["ghq", "list", "-p"] }]
            },
            "somethingElse": 1
        });
        assert_eq!(check(&settings), []);
    }

    #[test]
    fn keys_the_schema_does_not_know_are_kept_and_ignored() {
        let settings = json!({ "claude": { "model": 1 }, "codex": { "effort": "high" } });
        assert_eq!(check(&settings), Vec::new());
    }

    #[test]
    fn a_value_of_the_wrong_kind_is_a_problem_where_it_is() {
        let problems = check(&json!({ "theme": "blue", "keymap": { "send": "Enter" } }));
        let paths: Vec<&str> = problems.iter().map(|p| p.path.as_str()).collect();
        assert!(paths.contains(&"/theme"), "{problems:?}");
        assert!(paths.contains(&"/keymap/send"), "{problems:?}");
    }

    #[test]
    fn a_setting_with_a_problem_takes_its_default_and_the_others_apply() {
        let (_dir, path) = written("fontScale = 9\nfoldThinking = true\n");
        let loaded = load(&path);
        assert_eq!(loaded.settings, json!({ "foldThinking": true }));
        assert_eq!(loaded.problems.len(), 1);
        assert_eq!(loaded.problems[0].path, "/fontScale");
        assert!(loaded.readable);
    }

    #[test]
    fn a_folder_source_with_a_problem_is_left_out_and_the_other_sources_apply() {
        let (_dir, path) = written("[folders]\nrecent = -1\npinned = [\"~/x\"]\n");
        let loaded = load(&path);
        assert_eq!(loaded.settings, json!({ "folders": { "pinned": ["~/x"] } }));
        let paths: Vec<_> = loaded.problems.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(paths, ["/folders/recent"]);
    }

    #[test]
    fn a_value_the_schema_takes_but_the_app_cannot_read_is_a_problem_of_its_own() {
        let (_dir, path) = written("[folders]\nrecent = 20.0\npinned = [\"~/p\"]\n");
        let loaded = load(&path);
        assert_eq!(loaded.settings, json!({ "folders": { "pinned": ["~/p"] } }));
        let paths: Vec<_> = loaded.problems.iter().map(|p| p.path.as_str()).collect();
        assert_eq!(paths, ["/folders/recent"]);
    }

    #[test]
    fn a_file_that_is_not_settings_is_one_problem_and_none_of_it_applies() {
        let (_dir, path) = written("{ not toml");
        let loaded = load(&path);
        assert_eq!(loaded.settings, json!({}));
        assert_eq!(loaded.problems.len(), 1);
        assert!(!loaded.readable);
    }

    #[test]
    fn a_file_that_could_not_be_read_is_not_saved_over() {
        let (_dir, path) = written("{ not toml");
        let refused = save(&path, json!({ "toolWrap": "scroll" })).unwrap_err();
        assert_eq!(refused.len(), 1);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not toml");
    }

    #[test]
    fn saved_settings_name_their_schema_on_their_first_line() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let loaded = save(&path, json!({ "toolWrap": "scroll" })).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(
            text.starts_with(&format!("#:schema {SCHEMA_URL}\n")),
            "{text}"
        );
        assert_eq!(loaded.settings["toolWrap"], "scroll");
    }

    #[test]
    fn settings_with_problems_are_not_saved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let problems = save(&path, json!({ "toolWrap": "sideways" })).unwrap_err();
        assert_eq!(problems[0].path, "/toolWrap");
        assert!(!path.exists());
    }
}
