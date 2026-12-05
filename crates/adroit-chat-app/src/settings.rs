//! The user's settings: `settings.json` in the app's configuration
//! directory, passed to the Chat's page as they are.

use std::path::Path;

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

/// The settings at `path`: none when there is no file; the defaults, with a
/// warning, when it cannot be read.
pub fn read(path: &Path) -> Value {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return json!({}),
        Err(error) => {
            tracing::warn!(path = %path.display(), %error, "could not read the settings");
            return json!({});
        }
    };
    parse(&text).unwrap_or_else(|error| {
        tracing::warn!(path = %path.display(), %error, "ignored the settings");
        json!({})
    })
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
}
