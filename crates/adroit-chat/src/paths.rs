//! The session's folder as the window offers it to the Chat, as Git would
//! see it: `@` path completion, the entries of the folder written so far
//! whose names start with what follows it, and the files a path written
//! without its folder may name.

use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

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
/// left out, and names starting with a dot as `hidden` says. The folder may be
/// above `root`, written with `..`, and a query ending in `..` offers that
/// folder first, to go on in. An absolute path completes nothing.
pub fn complete(root: &Path, query: &str, cap: usize, hidden: Hidden) -> Vec<PathItem> {
    let (folder, typed) = match query.rfind('/') {
        Some(at) => (&query[..=at], &query[at + 1..]),
        None => ("", query),
    };
    let mut climbs = false;
    for part in Path::new(folder).components() {
        match part {
            Component::Normal(_) => {}
            Component::ParentDir => climbs = true,
            _ => return Vec::new(),
        }
    }
    let written = root.join(folder);
    let dir = if climbs {
        real(&written)
    } else {
        Some(written)
    };
    let Some(dir) = dir.filter(|dir| dir.is_dir()) else {
        return Vec::new();
    };
    let detail = if folder.is_empty() { "./" } else { folder };
    let typed = typed.to_lowercase();
    let dotted = hidden == Hidden::Always || typed.starts_with('.');
    let mut items: Vec<PathItem> = walker(&dir)
        .max_depth(Some(1))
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
                uri: (!directory).then(|| file_uri(&dir.join(&name))),
                label: if directory { format!("{name}/") } else { name },
                insert_text: format!("@{path}"),
                detail: detail.into(),
                kind: if directory { "directory" } else { "file" },
            })
        })
        .collect();
    items.sort_by(|a, b| {
        (b.kind == "directory")
            .cmp(&(a.kind == "directory"))
            .then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase()))
    });
    if typed == ".." {
        items.insert(
            0,
            PathItem {
                label: "../".into(),
                insert_text: format!("@{folder}../"),
                detail: detail.into(),
                kind: "directory",
                uri: None,
            },
        );
    }
    items.truncate(cap);
    items
}

/// The folder `dir` leads to, with no `..` left in it: past the links on its
/// way, since the system follows a link before the `..` after it.
#[cfg(not(windows))]
fn real(dir: &Path) -> Option<PathBuf> {
    dir.canonicalize().ok()
}

/// As above, but Windows takes `..` off the path as written, and its
/// canonical paths (`\\?\C:\…`) are not what a file URI holds.
#[cfg(windows)]
fn real(dir: &Path) -> Option<PathBuf> {
    std::path::absolute(dir).ok()
}

/// A walk over `dir` as Git sees it: what it ignores left out, with or
/// without a repository, and never into `.git`. Links are not followed.
fn walker(dir: &Path) -> ignore::WalkBuilder {
    let mut walker = ignore::WalkBuilder::new(dir);
    walker
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git");
    walker
}

/// The files under `root` whose paths end with the whole segments of
/// `written`, a relative path: nearest `root` first, then by path, at most
/// `cap`, from what a walk of at most `within` reaches. What Git ignores and
/// names starting with a dot are left out, and a path that is absolute or
/// climbs out with `..` finds nothing.
pub fn find(root: &Path, written: &str, cap: usize, within: Duration) -> Vec<PathBuf> {
    let mut wanted = Vec::new();
    for part in written.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." => return Vec::new(),
            part => wanted.push(part),
        }
    }
    if wanted.is_empty() || Path::new(written).has_root() || written.contains(':') {
        return Vec::new();
    }
    let started = Instant::now();
    let mut found = Vec::new();
    for entry in walker(root).hidden(true).build() {
        if found.len() >= cap || started.elapsed() > within {
            break;
        }
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let Ok(relative) = entry.path().strip_prefix(root) else {
            continue;
        };
        let parts: Vec<_> = relative.components().collect();
        let ends = parts.len() >= wanted.len()
            && parts[parts.len() - wanted.len()..]
                .iter()
                .zip(&wanted)
                .all(|(part, want)| part.as_os_str() == *want);
        if ends {
            found.push(entry.into_path());
        }
    }
    found.sort_by(|a, b| {
        a.components()
            .count()
            .cmp(&b.components().count())
            .then_with(|| a.cmp(b))
    });
    found
}

/// Those of `paths` that are absolute and there, in their order.
pub fn existing(paths: impl IntoIterator<Item = impl Into<String>>) -> Vec<String> {
    paths
        .into_iter()
        .map(Into::into)
        .filter(|path| {
            let path = Path::new(path);
            path.is_absolute() && path.exists()
        })
        .collect()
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

    /// A session's folder `work/app` with a folder and files beside it.
    fn siblings() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        for file in [
            "work/app/src/main.ts",
            "work/lib/util.ts",
            "work/out/built.js",
            "work/notes.md",
            "work/.env",
            "top.md",
        ] {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        std::fs::write(dir.path().join("work/.gitignore"), "out/\n").unwrap();
        let root = dir.path().join("work/app");
        (dir, root)
    }

    #[test]
    fn a_folder_above_lists_its_entries_as_any_other_does() {
        let (_dir, root) = siblings();
        assert_eq!(labels(&root, "../"), ["app/", "lib/", "notes.md"]);
        assert_eq!(labels(&root, "../."), [".env", ".gitignore"]);
        assert_eq!(labels(&root, "../L"), ["lib/"]);
        assert_eq!(labels(&root, "../lib/"), ["util.ts"]);
        assert_eq!(labels(&root, "../../"), ["work/", "top.md"]);
        assert_eq!(labels(&root, "src/../"), ["src/"]);
        assert_eq!(complete(&root, "../", 2, Hidden::Always).len(), 2);
    }

    #[test]
    fn a_path_above_is_inserted_as_written_and_links_to_a_file_without_dots() {
        let (dir, root) = siblings();
        let folder = complete(&root, "../li", 10, Hidden::Typed).remove(0);
        assert_eq!(folder.insert_text, "@../lib/");
        assert_eq!(folder.detail, "../");
        let file = complete(&root, "../lib/ut", 10, Hidden::Typed).remove(0);
        assert_eq!(file.insert_text, "@../lib/util.ts");
        let real = real(&dir.path().join("work/lib/util.ts")).unwrap();
        assert_eq!(file.uri, Some(file_uri(&real)));
    }

    #[cfg(unix)]
    #[test]
    fn a_path_above_a_linked_folder_links_to_the_file_that_was_listed() {
        let (dir, root) = siblings();
        let elsewhere = tempfile::tempdir().unwrap();
        std::fs::write(elsewhere.path().join("notes.md"), "").unwrap();
        let linked = elsewhere.path().join("linked");
        std::os::unix::fs::symlink(&root, &linked).unwrap();
        let item = complete(&linked, "../no", 10, Hidden::Typed).remove(0);
        let real = dir.path().canonicalize().unwrap().join("work/notes.md");
        assert_eq!(item.uri, Some(format!("file://{}", real.display())));
    }

    #[test]
    fn two_dots_offer_the_folder_above_to_go_on_in() {
        let (_dir, root) = siblings();
        std::fs::write(root.join("..odd"), "").unwrap();
        let items = complete(&root, "..", 10, Hidden::Typed);
        assert_eq!(items[0].label, "../");
        assert_eq!(items[0].insert_text, "@../");
        assert_eq!(items[0].kind, "directory");
        assert_eq!(items[0].uri, None);
        assert_eq!(items[1].label, "..odd");
        let further = complete(&root, "../..", 10, Hidden::Typed);
        assert_eq!(further.len(), 1);
        assert_eq!(further[0].insert_text, "@../../");
        assert_eq!(complete(&root, "missing/..", 10, Hidden::Typed), []);
    }

    #[test]
    fn an_absolute_path_or_one_from_home_completes_nothing() {
        let dir = tree();
        assert!(complete(dir.path(), "/etc/", 10, Hidden::Typed).is_empty());
        assert!(complete(dir.path(), "/..", 10, Hidden::Typed).is_empty());
        assert!(complete(dir.path(), "~/", 10, Hidden::Typed).is_empty());
    }

    #[test]
    fn at_most_cap_entries_are_given() {
        let dir = tree();
        assert_eq!(complete(dir.path(), "", 2, Hidden::Typed).len(), 2);
    }

    fn found(root: &Path, written: &str) -> Vec<String> {
        find(root, written, 100, Duration::from_secs(5))
            .into_iter()
            .map(|p| {
                p.strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect()
    }

    fn sessions() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for file in [
            "src/server/session.ts",
            "src/auth/session.ts",
            "session.ts",
            "src/ui/Session.ts",
            "target/session.ts",
            ".claude/worktrees/fix/session.ts",
            ".git/session.ts",
        ] {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        std::fs::write(dir.path().join(".gitignore"), "target/\n").unwrap();
        dir
    }

    #[test]
    fn a_bare_name_is_found_in_any_folder_nearest_first() {
        let dir = sessions();
        assert_eq!(
            found(dir.path(), "session.ts"),
            ["session.ts", "src/auth/session.ts", "src/server/session.ts"]
        );
    }

    #[test]
    fn a_partial_path_matches_by_whole_trailing_segments() {
        let dir = sessions();
        assert_eq!(
            found(dir.path(), "server/session.ts"),
            ["src/server/session.ts"]
        );
        assert_eq!(
            found(dir.path(), "./auth/session.ts"),
            ["src/auth/session.ts"]
        );
        assert!(found(dir.path(), "erver/session.ts").is_empty());
    }

    #[test]
    fn what_git_ignores_and_hidden_folders_are_not_searched() {
        let dir = sessions();
        let all = found(dir.path(), "session.ts");
        assert!(
            all.iter()
                .all(|p| !p.starts_with("target/") && !p.starts_with('.'))
        );
    }

    #[test]
    fn a_path_that_is_absolute_or_climbs_out_finds_nothing() {
        let dir = sessions();
        assert!(found(dir.path(), "../session.ts").is_empty());
        assert!(found(dir.path(), "src/../session.ts").is_empty());
        let absolute = dir.path().join("session.ts");
        assert!(found(dir.path(), &absolute.to_string_lossy()).is_empty());
        assert!(found(dir.path(), "").is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_out_of_the_folder_is_not_followed() {
        let outside = sessions();
        let dir = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("linked")).unwrap();
        assert!(found(dir.path(), "session.ts").is_empty());
    }

    #[test]
    fn at_most_cap_files_are_found() {
        let dir = sessions();
        assert_eq!(
            find(dir.path(), "session.ts", 1, Duration::from_secs(5)).len(),
            1
        );
    }

    #[test]
    fn a_search_out_of_time_stops_with_what_it_found() {
        let dir = sessions();
        assert!(find(dir.path(), "session.ts", 100, Duration::ZERO).is_empty());
    }

    #[test]
    fn existing_paths_are_the_absolute_ones_there() {
        let dir = sessions();
        let there = dir.path().join("session.ts").to_string_lossy().into_owned();
        let folder = dir.path().join("src").to_string_lossy().into_owned();
        let gone = dir.path().join("gone.ts").to_string_lossy().into_owned();
        assert_eq!(
            existing([there.clone(), "session.ts".into(), gone, folder.clone()]),
            [there, folder]
        );
    }
}
