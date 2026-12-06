//! Folder paths as the start form takes them: `~` for the home folder, and
//! a typed path completed one folder at a time.

use std::path::{Path, PathBuf};

/// How many completions are offered at most.
const COMPLETIONS: usize = 200;

/// `typed` with a leading `~` read as `home`.
pub fn expanded(typed: &str, home: Option<&Path>) -> PathBuf {
    match (typed.strip_prefix('~'), home) {
        (Some(""), Some(home)) => home.to_path_buf(),
        (Some(rest), Some(home)) if rest.starts_with('/') => {
            home.join(rest.trim_start_matches('/'))
        }
        _ => PathBuf::from(typed),
    }
}

/// The folders that complete the last segment of `typed`, each written as
/// `typed` is up to that segment and ending in `/`, in name order. Names
/// starting with a dot are offered only once the segment starts with one.
pub fn completions(typed: &str, home: Option<&Path>) -> Vec<String> {
    let typed = if typed == "~" { "~/" } else { typed };
    let Some((parent, segment)) = typed.rsplit_once('/') else {
        return Vec::new();
    };
    let parent = format!("{parent}/");
    let dir = expanded(&parent, home);
    if !dir.is_absolute() {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let wanted = segment.to_lowercase();
    let hidden = segment.starts_with('.');
    let mut names: Vec<String> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_string();
            if name.starts_with('.') && !hidden {
                return None;
            }
            if !name.to_lowercase().starts_with(&wanted) {
                return None;
            }
            // A link to a folder is a folder to work in.
            std::fs::metadata(entry.path())
                .ok()
                .filter(|metadata| metadata.is_dir())?;
            Some(name)
        })
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    names
        .into_iter()
        .take(COMPLETIONS)
        .map(|name| format!("{parent}{name}/"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn tree() -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        for dir in [
            "work/adroit-chat",
            "work/acp-adapter",
            "work/Notes",
            "work/.git",
        ] {
            std::fs::create_dir_all(root.path().join(dir)).unwrap();
        }
        std::fs::write(root.path().join("work/apple.txt"), "").unwrap();
        root
    }

    #[test]
    fn a_segment_is_completed_by_the_folders_whose_names_start_with_it_whatever_their_case() {
        let root = tree();
        let base = root.path().display().to_string();
        assert_eq!(
            completions(&format!("{base}/work/a"), None),
            [
                format!("{base}/work/acp-adapter/"),
                format!("{base}/work/adroit-chat/"),
            ]
        );
        assert_eq!(
            completions(&format!("{base}/work/n"), None),
            [format!("{base}/work/Notes/")]
        );
    }

    #[test]
    fn an_empty_segment_offers_every_folder_but_the_hidden_ones() {
        let root = tree();
        let base = root.path().display().to_string();
        assert_eq!(
            completions(&format!("{base}/work/"), None),
            [
                format!("{base}/work/acp-adapter/"),
                format!("{base}/work/adroit-chat/"),
                format!("{base}/work/Notes/"),
            ]
        );
    }

    #[test]
    fn hidden_folders_are_offered_once_a_dot_is_typed() {
        let root = tree();
        let base = root.path().display().to_string();
        assert_eq!(
            completions(&format!("{base}/work/."), None),
            [format!("{base}/work/.git/")]
        );
    }

    #[test]
    fn a_tilde_is_completed_in_the_home_folder_and_kept_as_typed() {
        let root = tree();
        assert_eq!(
            completions("~/work/ad", Some(root.path())),
            ["~/work/adroit-chat/"]
        );
        assert_eq!(completions("~", Some(root.path())), ["~/work/"]);
    }

    #[test]
    fn a_relative_path_or_a_missing_folder_is_not_completed() {
        let root = tree();
        let base = root.path().display().to_string();
        assert_eq!(completions("work/a", None), Vec::<String>::new());
        assert_eq!(completions("adroit", None), Vec::<String>::new());
        assert_eq!(
            completions(&format!("{base}/gone/a"), None),
            Vec::<String>::new()
        );
    }

    #[test]
    fn a_tilde_names_the_home_folder() {
        let home = Path::new("/Users/me");
        assert_eq!(expanded("~", Some(home)), PathBuf::from("/Users/me"));
        assert_eq!(
            expanded("~/work", Some(home)),
            PathBuf::from("/Users/me/work")
        );
        assert_eq!(
            expanded("~other/work", Some(home)),
            PathBuf::from("~other/work")
        );
        assert_eq!(expanded("/work", Some(home)), PathBuf::from("/work"));
    }
}
