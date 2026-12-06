//! The app's files: those people edit by hand are TOML, read as JSON values
//! so a JSON Schema checks them, and written back over what a person wrote,
//! keeping its comments, order and formatting; each is written whole, so a
//! reader never sees half of one.

use std::path::Path;

use serde_json::{Map, Value};
use toml_edit::{ArrayOfTables, DocumentMut, InlineTable, Item, Table};

/// The values in `text`, a TOML document.
pub fn parse(text: &str) -> Result<Value, String> {
    toml::from_str::<Value>(text).map_err(|error| error.to_string())
}

/// `text`, a TOML document (none for no file yet), changed to hold `value`
/// and nothing else, with what is left as it was written as it was; its
/// first line names `schema` for editors that check it (`#:schema`).
pub fn written(text: Option<&str>, value: &Value, schema: &str) -> Result<String, String> {
    let mut document = match text {
        Some(text) => text
            .parse::<DocumentMut>()
            .map_err(|error| error.to_string())?,
        None => DocumentMut::new(),
    };
    let Value::Object(value) = value else {
        return Err("a TOML file holds a table".into());
    };
    merge(document.as_table_mut(), value);
    let text = document.to_string();
    let directive = format!("#:schema {schema}\n");
    Ok(if text.starts_with("#:schema ") {
        text
    } else if text.trim().is_empty() {
        directive
    } else {
        format!("{directive}\n{text}")
    })
}

/// `table` holding `value`: a key it has with the value it holds is left as
/// it is written, a table in both is merged key by key, and a key
/// `value` does not have, or has as null, is taken out.
fn merge(table: &mut Table, value: &Map<String, Value>) {
    let gone: Vec<String> = table
        .iter()
        .map(|(key, _)| key.to_string())
        .filter(|key| value.get(key).is_none_or(Value::is_null))
        .collect();
    for key in gone {
        table.remove(&key);
    }
    for (key, new) in value.iter().filter(|(_, new)| !new.is_null()) {
        match (table.get_mut(key), new) {
            (Some(item), new) if json_of(item) == *new => {}
            (Some(Item::Table(inner)), Value::Object(new)) => merge(inner, new),
            (Some(Item::ArrayOfTables(tables)), Value::Array(new))
                if new.iter().all(Value::is_object) =>
            {
                merge_tables(tables, new);
            }
            (Some(Item::Value(old)), new) if !is_tables(new) => {
                let decor = old.decor().clone();
                let mut replaced = value_of(new);
                *replaced.decor_mut() = decor;
                *old = replaced;
            }
            (_, new) => {
                table.insert(key, item_of(new));
            }
        }
    }
}

/// `tables` holding `new`, one table to each object, each merged into the
/// table at its place.
fn merge_tables(tables: &mut ArrayOfTables, new: &[Value]) {
    while tables.len() > new.len() {
        tables.remove(tables.len() - 1);
    }
    for (index, object) in new.iter().enumerate() {
        let Value::Object(object) = object else {
            continue;
        };
        match tables.get_mut(index) {
            Some(table) => merge(table, object),
            None => {
                let mut table = Table::new();
                merge(&mut table, object);
                tables.push(table);
            }
        }
    }
}

/// An object, or a list of objects: written as tables of their own.
fn is_tables(value: &Value) -> bool {
    match value {
        Value::Object(_) => true,
        Value::Array(items) => !items.is_empty() && items.iter().all(Value::is_object),
        _ => false,
    }
}

fn item_of(value: &Value) -> Item {
    match value {
        Value::Object(object) => {
            let mut table = Table::new();
            merge(&mut table, object);
            Item::Table(table)
        }
        Value::Array(items) if is_tables(value) => {
            let mut tables = ArrayOfTables::new();
            merge_tables(&mut tables, items);
            Item::ArrayOfTables(tables)
        }
        _ => Item::Value(value_of(value)),
    }
}

fn value_of(value: &Value) -> toml_edit::Value {
    match value {
        Value::Bool(b) => (*b).into(),
        Value::Number(n) => match n.as_i64() {
            Some(i) => i.into(),
            None => n.as_f64().unwrap_or_default().into(),
        },
        Value::String(s) => s.as_str().into(),
        Value::Array(items) => {
            let mut array = toml_edit::Array::new();
            for item in items.iter().filter(|item| !item.is_null()) {
                array.push(value_of(item));
            }
            array.into()
        }
        Value::Object(object) => {
            let mut table = InlineTable::new();
            for (key, item) in object.iter().filter(|(_, item)| !item.is_null()) {
                table.insert(key, value_of(item));
            }
            table.into()
        }
        // Left out by the callers: TOML has no null.
        Value::Null => "".into(),
    }
}

/// What `item` holds, as JSON.
fn json_of(item: &Item) -> Value {
    match item {
        Item::None => Value::Null,
        Item::Value(value) => json_of_value(value),
        Item::Table(table) => Value::Object(
            table
                .iter()
                .map(|(key, item)| (key.to_string(), json_of(item)))
                .collect(),
        ),
        Item::ArrayOfTables(tables) => Value::Array(
            tables
                .iter()
                .map(|table| json_of(&Item::Table(table.clone())))
                .collect(),
        ),
    }
}

fn json_of_value(value: &toml_edit::Value) -> Value {
    match value {
        toml_edit::Value::String(s) => Value::String(s.value().clone()),
        toml_edit::Value::Integer(i) => Value::from(*i.value()),
        toml_edit::Value::Float(f) => serde_json::Number::from_f64(*f.value())
            .map(Value::Number)
            .unwrap_or(Value::Null),
        toml_edit::Value::Boolean(b) => Value::Bool(*b.value()),
        toml_edit::Value::Datetime(d) => Value::String(d.value().to_string()),
        toml_edit::Value::Array(array) => Value::Array(array.iter().map(json_of_value).collect()),
        toml_edit::Value::InlineTable(table) => Value::Object(
            table
                .iter()
                .map(|(key, value)| (key.to_string(), json_of_value(value)))
                .collect(),
        ),
    }
}

/// Writes `text` to `path`: to a file beside it first, which then takes its
/// place, so a reader never sees half of it, making its folder when there
/// is none.
pub fn write(path: &Path, text: &str) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(dir)?;
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    static WRITES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let write = WRITES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let partial = dir.join(format!(".{name}.{}.{write}.tmp", std::process::id()));
    let written = (|| {
        use std::io::Write;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        // Readable by the user alone until it is written: it may hold
        // credentials. The file replaced keeps who may read it.
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&partial)?;
        if let Ok(there) = std::fs::metadata(path) {
            file.set_permissions(there.permissions())?;
        }
        file.write_all(text.as_bytes())?;
        std::fs::rename(&partial, path)
    })();
    written.inspect_err(|_| {
        let _ = std::fs::remove_file(&partial);
    })
}

/// Writes `value` to `path` as indented JSON, whole as [`write`] writes.
pub fn write_json(path: &Path, value: &Value) -> std::io::Result<()> {
    let mut text = serde_json::to_string_pretty(value).map_err(std::io::Error::other)?;
    text.push('\n');
    write(path, &text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use serde_json::json;

    const SCHEMA: &str = "https://example.com/s.json";

    #[test]
    fn a_toml_document_is_read_as_the_values_it_holds() {
        let value = parse("theme = \"dark\"\n\n[keymap]\nsend = [\"Enter\"]\n").unwrap();
        assert_eq!(
            value,
            json!({ "theme": "dark", "keymap": { "send": ["Enter"] } })
        );
        assert!(parse("theme = ").is_err());
    }

    #[test]
    fn a_new_file_names_its_schema_on_its_first_line() {
        let text = written(None, &json!({ "theme": "dark" }), SCHEMA).unwrap();
        assert_eq!(text, format!("#:schema {SCHEMA}\n\ntheme = \"dark\"\n"));
        assert_eq!(parse(&text).unwrap(), json!({ "theme": "dark" }));
    }

    #[test]
    fn a_comment_and_a_key_left_as_it_was_survive_a_save() {
        let before = "#:schema x\n\n# Dark at night.\ntheme   =   'dark'  # mine\nfontScale = 1.2\n\n[keymap]\n# Enter sends.\nsend = [ \"Enter\" ]\n";
        let after = written(
            Some(before),
            &json!({ "theme": "dark", "fontScale": 1.5, "keymap": { "send": ["Enter"] } }),
            SCHEMA,
        )
        .unwrap();
        assert_eq!(
            after,
            "#:schema x\n\n# Dark at night.\ntheme   =   'dark'  # mine\nfontScale = 1.5\n\n[keymap]\n# Enter sends.\nsend = [ \"Enter\" ]\n"
        );
    }

    #[test]
    fn a_value_changed_keeps_the_comment_written_beside_it() {
        let after = written(
            Some("# Big.\nfontScale = 1.2 # zoomed\n"),
            &json!({ "fontScale": 1.3 }),
            SCHEMA,
        )
        .unwrap();
        assert!(
            after.ends_with("# Big.\nfontScale = 1.3 # zoomed\n"),
            "{after}"
        );
    }

    #[test]
    fn a_key_left_out_or_null_is_taken_out_and_a_new_one_added() {
        let after = written(
            Some("a = 1\nb = 2\n"),
            &json!({ "a": null, "c": { "d": [1, 2] } }),
            SCHEMA,
        )
        .unwrap();
        assert_eq!(parse(&after).unwrap(), json!({ "c": { "d": [1, 2] } }));
    }

    #[test]
    fn a_list_of_tables_is_merged_table_by_table() {
        let before = "[[agents]]\n# Work.\nid = \"work\"\nkind = \"claude\"\n\n[[agents]]\nid = \"g\"\nkind = \"goose\"\n";
        let after = written(
            Some(before),
            &json!({ "agents": [
                { "id": "work", "kind": "claude" },
                { "id": "g", "kind": "goose", "env": { "A": "1" } },
                { "id": "c", "kind": "codex" }
            ] }),
            SCHEMA,
        )
        .unwrap();
        assert!(
            after.contains("[[agents]]\n# Work.\nid = \"work\""),
            "{after}"
        );
        assert_eq!(
            parse(&after).unwrap()["agents"],
            json!([
                { "id": "work", "kind": "claude" },
                { "id": "g", "kind": "goose", "env": { "A": "1" } },
                { "id": "c", "kind": "codex" }
            ])
        );
        let fewer = written(
            Some(&after),
            &json!({ "agents": [{ "id": "work", "kind": "claude" }] }),
            SCHEMA,
        )
        .unwrap();
        assert_eq!(
            parse(&fewer).unwrap(),
            json!({ "agents": [{ "id": "work", "kind": "claude" }] })
        );
    }

    #[test]
    fn a_file_that_is_not_toml_is_not_written_over() {
        assert!(written(Some("theme = "), &json!({}), SCHEMA).is_err());
    }

    #[test]
    fn files_written_at_once_in_one_process_are_each_written_whole() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("recent.json");
        std::thread::scope(|scope| {
            let writers: Vec<_> = (0..16)
                .map(|n| {
                    let path = &path;
                    scope.spawn(move || write_json(path, &json!({ "n": n })))
                })
                .collect();
            for writer in writers {
                writer.join().unwrap().unwrap();
            }
        });
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(serde_json::from_str::<Value>(&text).unwrap()["n"].is_number());
        let left: Vec<_> = std::fs::read_dir(dir.path()).unwrap().collect();
        assert_eq!(left.len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn a_file_kept_private_stays_private_once_written() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agents.toml");
        std::fs::write(&path, "").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        write(&path, "a = 1\n").unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
