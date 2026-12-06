//! `@` path completion over the session's folder, for the window to offer
//! the Chat: the entries of the folder written so far, as Git would see
//! them, whose names start with what follows it.

use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

/// When names starting with a dot, hidden by convention, are offered.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Hidden {
    /// Once the name written so far starts with a dot.
    #[default]
    Typed,
    /// With the rest.
    Always,
}

/// A path the Chat offers, as its `CompletionItem` reads it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathItem {
    pub label: String,
    pub insert_text: String,
    pub detail: String,
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
}

/// The entries completing `query` under `root`: in the folder `query` names
/// up to its last `/`, those whose names start with the rest, ignoring
/// case; folders first, then by name, at most `cap`. Files Git ignores are
/// left out, names starting with a dot as `hidden` says, and a query that
/// leaves `root` completes nothing.
pub fn complete(root: &Path, query: &str, cap: usize, hidden: Hidden) -> Vec<PathItem> {
    let (folder, typed) = match query.rfind('/') {
        Some(at) => (&query[..=at], &query[at + 1..]),
        None => ("", query),
    };
    let leaves = Path::new(folder)
        .components()
        .any(|c| !matches!(c, Component::Normal(_)));
    if leaves {
        return Vec::new();
    }
    let dir = root.join(folder);
    let typed = typed.to_lowercase();
    let dotted = hidden == Hidden::Always || typed.starts_with('.');
    let mut items: Vec<PathItem> = ignore::WalkBuilder::new(&dir)
        .max_depth(Some(1))
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git")
        .build()
        .filter_map(Result::ok)
        .filter(|entry| entry.depth() == 1)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.to_lowercase().starts_with(&typed) || (name.starts_with('.') && !dotted) {
                return None;
            }
            let directory = entry.file_type().is_some_and(|t| t.is_dir());
            let path = format!("{folder}{name}{}", if directory { "/" } else { "" });
            Some(PathItem {
                label: if directory { format!("{name}/") } else { name },
                insert_text: format!("@{path}"),
                detail: if folder.is_empty() {
                    "./".into()
                } else {
                    folder.into()
                },
                kind: if directory { "directory" } else { "file" },
                uri: (!directory).then(|| file_uri(&root.join(&path))),
            })
        })
        .collect();
    items.sort_by(|a, b| {
        (b.kind == "directory")
            .cmp(&(a.kind == "directory"))
            .then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase()))
    });
    items.truncate(cap);
    items
}

fn file_uri(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let encoded: String = text
        .chars()
        .map(|c| match c {
            ' ' => "%20".to_string(),
            '#' => "%23".to_string(),
            '?' => "%3F".to_string(),
            '%' => "%25".to_string(),
            c => c.to_string(),
        })
        .collect();
    if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn tree() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for file in [
            "README.md",
            "src/main.ts",
            "src/Server/login.ts",
            "target/debug/out",
            "notes with space.md",
            ".env",
            "src/.cache/x",
        ] {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        std::fs::write(dir.path().join(".gitignore"), "target/\n").unwrap();
        dir
    }

    fn labels(root: &Path, query: &str) -> Vec<String> {
        complete(root, query, 100, Hidden::Typed)
            .into_iter()
            .map(|i| i.label)
            .collect()
    }

    #[test]
    fn the_top_folder_lists_folders_first_without_what_git_ignores() {
        let dir = tree();
        assert_eq!(
            labels(dir.path(), ""),
            ["src/", "notes with space.md", "README.md"]
        );
    }

    #[test]
    fn a_name_starting_with_a_dot_is_offered_once_a_dot_is_typed() {
        let dir = tree();
        assert_eq!(labels(dir.path(), "."), [".env", ".gitignore"]);
        assert_eq!(labels(dir.path(), "src/"), ["Server/", "main.ts"]);
        assert_eq!(labels(dir.path(), "src/."), [".cache/"]);
    }

    #[test]
    fn hidden_names_are_offered_with_the_rest_when_always_shown() {
        let dir = tree();
        let labels: Vec<String> = complete(dir.path(), "", 100, Hidden::Always)
            .into_iter()
            .map(|i| i.label)
            .collect();
        assert_eq!(
            labels,
            [
                "src/",
                ".env",
                ".gitignore",
                "notes with space.md",
                "README.md"
            ]
        );
    }

    #[test]
    fn a_folder_lists_what_is_in_it_whose_names_start_with_the_rest_ignoring_case() {
        let dir = tree();
        assert_eq!(labels(dir.path(), "src/s"), ["Server/"]);
        assert_eq!(labels(dir.path(), "src/Server/"), ["login.ts"]);
    }

    #[test]
    fn a_file_is_written_as_at_path_and_links_to_its_file() {
        let dir = tree();
        let item = complete(dir.path(), "src/ma", 10, Hidden::Typed).remove(0);
        assert_eq!(item.insert_text, "@src/main.ts");
        assert_eq!(item.kind, "file");
        assert_eq!(
            item.uri,
            Some(format!("file://{}/src/main.ts", dir.path().display()))
        );
    }

    #[test]
    fn a_uri_escapes_what_a_uri_cannot_hold() {
        let dir = tree();
        let item = complete(dir.path(), "notes", 10, Hidden::Typed).remove(0);
        assert!(item.uri.unwrap().ends_with("/notes%20with%20space.md"));
    }

    #[test]
    fn a_query_that_leaves_the_folder_completes_nothing() {
        let dir = tree();
        assert!(complete(dir.path(), "../", 10, Hidden::Typed).is_empty());
        assert!(complete(dir.path(), "/etc/", 10, Hidden::Typed).is_empty());
    }

    #[test]
    fn at_most_cap_entries_are_given() {
        let dir = tree();
        assert_eq!(complete(dir.path(), "", 2, Hidden::Typed).len(), 2);
    }
}
