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
}
