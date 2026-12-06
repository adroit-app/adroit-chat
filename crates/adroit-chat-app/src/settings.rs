//! The user's settings: `settings.json` in the app's configuration
//! directory, passed to the Chat's page as they are.

use std::path::Path;

use serde::Serialize;
use serde_json::{Value, json};

/// The settings file's name in the app's configuration directory.
pub const FILE: &str = "settings.json";

/// The settings in `text`: a JSON object. Anything else is an error, and
/// the defaults hold.
pub fn parse(text: &str) -> Result<Value, String> {
    match serde_json::from_str::<Value>(text) {
        Ok(value) if value.is_object() => Ok(value),
        Ok(_) => Err("the settings must be a JSON object".into()),
        Err(error) => Err(error.to_string()),
    }
}

/// The settings that apply at `path`, each problem warned of on the terminal.
pub fn read(path: &Path) -> Value {
    let loaded = load(path);
    for problem in &loaded.problems {
        tracing::warn!(path = %path.display(), at = %problem.path, message = %problem.message, "ignored a setting");
    }
    loaded.settings
}

/// The JSON Schema of `settings.json`, which the file names in `$schema`.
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

/// What does not hold in `settings` against [`SCHEMA`].
pub fn check(settings: &Value) -> Vec<Problem> {
    let schema: Value = serde_json::from_str(SCHEMA).expect("the schema is JSON");
    let validator = jsonschema::validator_for(&schema).expect("the schema is valid");
    validator
        .iter_errors(settings)
        .map(|error| Problem {
            path: error.instance_path().to_string(),
            message: error.to_string(),
        })
        .collect()
}

/// `settings` without the top-level settings that `problems` are in.
fn applied(settings: &Value, problems: &[Problem]) -> Value {
    let mut settings = settings.clone();
    if let Some(object) = settings.as_object_mut() {
        for problem in problems {
            let key = problem.path.trim_start_matches('/').split('/').next();
            if let Some(key) = key.filter(|key| !key.is_empty()) {
                object.remove(&key.replace("~1", "/").replace("~0", "~"));
            }
        }
    }
    settings
}

/// The settings at `path`, checked: no file is no settings; a file that is
/// not a JSON object is one problem, and none of it applies.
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

/// Writes `settings` to `path` when they hold, naming the schema; the
/// problems, and nothing written, when they do not or when the file there
/// could not be read: that file is the user's to mend, not to be written over.
pub fn save(path: &Path, mut settings: Value) -> Result<Loaded, Vec<Problem>> {
    let there = load(path);
    if !there.readable {
        return Err(there.problems);
    }
    if let Some(object) = settings.as_object_mut() {
        object.entry("$schema").or_insert_with(|| json!(SCHEMA_URL));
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

/// Writes `settings` to `path` as indented JSON, so the file stays easy to
/// edit by hand, making its folder when there is none.
pub fn write(path: &Path, settings: &Value) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut text = serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?;
    text.push('\n');
    std::fs::write(path, text)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_keymap_is_read_as_it_is_written() {
        let settings = parse(r#"{ "keymap": { "send": ["Enter"] } }"#).unwrap();
        assert_eq!(settings["keymap"]["send"], json!(["Enter"]));
    }

    #[test]
    fn settings_that_are_not_an_object_are_refused() {
        assert!(parse("[]").is_err());
        assert!(parse("{").is_err());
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
        assert!(std::fs::read_to_string(&path).unwrap().ends_with("}\n"));
    }

    #[test]
    fn settings_the_schema_describes_have_no_problems() {
        let settings = json!({
            "theme": "dark",
            "fontScale": 1.2,
            "keymap": { "send": ["Mod+Enter"] },
            "markdown": { "math": true, "rawHtml": "filter" },
            "claude": { "model": "opus", "permissionMode": "plan" },
            "somethingElse": 1
        });
        assert_eq!(check(&settings), []);
    }

    #[test]
    fn codex_can_be_the_default_agent_with_its_model() {
        let settings = json!({ "defaultAgent": "codex", "codex": { "model": "gpt-5.5" } });
        assert_eq!(check(&settings), Vec::new());
        let unknown = check(&json!({ "defaultAgent": "aider", "codex": { "effort": "high" } }));
        let mut paths: Vec<_> = unknown.iter().map(|p| p.path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, ["/codex", "/defaultAgent"]);
    }

    #[test]
    fn every_agent_named_on_the_command_line_can_be_the_default_agent_but_acp() {
        for name in [
            "claude", "codex", "gemini", "opencode", "goose", "qwen", "pi",
        ] {
            assert_eq!(
                check(&json!({ "defaultAgent": name })),
                Vec::new(),
                "{name}"
            );
        }
        assert_eq!(check(&json!({ "defaultAgent": "acp" })).len(), 1);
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
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        std::fs::write(&path, r#"{ "fontScale": 9, "foldThinking": true }"#).unwrap();
        let loaded = load(&path);
        assert_eq!(loaded.settings, json!({ "foldThinking": true }));
        assert_eq!(loaded.problems.len(), 1);
        assert_eq!(loaded.problems[0].path, "/fontScale");
        assert!(loaded.readable);
    }

    #[test]
    fn a_file_that_is_not_settings_is_one_problem_and_none_of_it_applies() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        std::fs::write(&path, "{ not json").unwrap();
        let loaded = load(&path);
        assert_eq!(loaded.settings, json!({}));
        assert_eq!(loaded.problems.len(), 1);
        assert!(!loaded.readable);
    }

    #[test]
    fn a_file_that_could_not_be_read_is_not_saved_over() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        std::fs::write(&path, "{ not json").unwrap();
        let refused = save(&path, json!({ "toolWrap": "scroll" })).unwrap_err();
        assert_eq!(refused.len(), 1);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
    }

    #[test]
    fn saved_settings_name_their_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        let loaded = save(&path, json!({ "toolWrap": "scroll" })).unwrap();
        assert_eq!(loaded.file["$schema"], SCHEMA_URL);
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
