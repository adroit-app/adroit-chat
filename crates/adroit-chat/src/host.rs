//! The requests the Chat's page makes of its host that need no window —
//! paths under a folder, opening a file or a link, opening or revealing an
//! image — served wherever the host serves them: the Tauri plugin in-process,
//! or a server over a connection of its own. Requests are named and carry
//! their arguments as `@adroit-app/chat-core/host` sends them.

use std::path::PathBuf;
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;

use crate::bridge::UiError;
use crate::images::ShownImage;
use crate::paths::Hidden;

/// The most paths one completion lists.
const PATHS: usize = 200;

/// The most files one search for a written path finds.
const FOUND: usize = 50;

/// How long one search for a written path walks the folder.
const SEARCHING: Duration = Duration::from_secs(2);

/// A request the page makes of its host, by its name.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(
    tag = "command",
    content = "args",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    /// The paths completing `query` in the folder `root`, for the Chat's `@`.
    CompletePath {
        root: PathBuf,
        query: String,
        #[serde(default)]
        hidden: Option<Hidden>,
    },
    /// Those of `paths`, absolute ones, that are there.
    ExistingFiles { paths: Vec<String> },
    /// The files under the folder `root` whose paths end with `path`.
    FindFiles { root: PathBuf, path: String },
    /// Opens a file in the system's app for it.
    OpenLocation { path: String },
    /// Opens a web or mail link in the system's browser.
    OpenLink { url: String },
    /// Opens an image the page shows in the system's app for its type.
    ImageOpen { image: ShownImage },
    /// Shows the file of an image the page shows in the file manager.
    ImageReveal { image: ShownImage },
}

impl Request {
    /// The request named `command` with `args`, as the page sends them; one
    /// this module does not serve is refused.
    pub fn parse(command: impl AsRef<str>, args: Value) -> Result<Self, UiError> {
        let command = command.as_ref();
        serde_json::from_value(serde_json::json!({ "command": command, "args": args }))
            .map_err(|error| UiError::invalid(format!("{command}: {error}")))
    }
}

/// The host's services, with where an image with no file of its own is kept
/// for the system to open it.
#[derive(Clone, Debug)]
pub struct Services {
    pub image_cache: PathBuf,
}

impl Services {
    pub fn new(image_cache: impl Into<PathBuf>) -> Self {
        Self {
            image_cache: image_cache.into(),
        }
    }

    /// Answers `request` as the page reads the answer.
    pub async fn serve(&self, request: Request) -> Result<Value, UiError> {
        match request {
            Request::CompletePath {
                root,
                query,
                hidden,
            } => {
                let items = blocking(move || {
                    crate::paths::complete(&root, &query, PATHS, hidden.unwrap_or_default())
                })
                .await?;
                json(items)
            }
            Request::ExistingFiles { paths } => json(crate::paths::existing(paths)),
            Request::FindFiles { root, path } => {
                let found: Vec<String> = blocking(move || {
                    crate::paths::find(&root, &path, FOUND, SEARCHING)
                        .into_iter()
                        .map(|file| file.to_string_lossy().into_owned())
                        .collect()
                })
                .await?;
                json(found)
            }
            Request::OpenLocation { path } => {
                crate::opener::open_file(&path).map_err(|e| UiError::invalid(e.to_string()))?;
                Ok(Value::Null)
            }
            Request::OpenLink { url } => {
                if !crate::opener::is_web_link(&url) {
                    return Err(UiError::invalid(format!("not a web link: {url}")));
                }
                crate::opener::open(&url).map_err(|e| UiError::invalid(e.to_string()))?;
                Ok(Value::Null)
            }
            Request::ImageOpen { image } => {
                let file = self.image_file(&image)?;
                crate::opener::open(&file.to_string_lossy())
                    .map_err(|e| UiError::invalid(e.to_string()))?;
                Ok(Value::Null)
            }
            Request::ImageReveal { image } => {
                let file = self.image_file(&image)?;
                crate::opener::reveal(&file).map_err(|e| UiError::invalid(e.to_string()))?;
                Ok(Value::Null)
            }
        }
    }

    /// The file `image` is, kept in the cache when it has none of its own.
    pub fn image_file(&self, image: &ShownImage) -> Result<PathBuf, UiError> {
        crate::images::file_of(image, &self.image_cache).map_err(UiError::invalid)
    }
}

/// Walking a folder blocks; it runs off the runtime's threads.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, UiError> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| UiError::invalid(e.to_string()))
}

fn json(value: impl serde::Serialize) -> Result<Value, UiError> {
    serde_json::to_value(value).map_err(|e| UiError::invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use serde_json::json;

    #[test]
    fn a_request_is_named_and_carries_its_arguments_as_the_page_sends_them() {
        assert_eq!(
            Request::parse(
                "complete_path",
                json!({ "root": "/work/app", "query": "src/", "hidden": "always" })
            )
            .unwrap(),
            Request::CompletePath {
                root: "/work/app".into(),
                query: "src/".into(),
                hidden: Some(Hidden::Always),
            }
        );
        assert_eq!(
            Request::parse("find_files", json!({ "root": "/work/app", "path": "b.ts" })).unwrap(),
            Request::FindFiles {
                root: "/work/app".into(),
                path: "b.ts".into(),
            }
        );
    }

    #[test]
    fn a_request_served_beside_a_window_is_not_one_of_these() {
        for command in [
            "pick_images",
            "copy_text",
            "image_share",
            "open_image",
            "prompt",
        ] {
            assert!(Request::parse(command, json!({})).is_err(), "{command}");
        }
    }

    #[tokio::test]
    async fn paths_complete_under_the_folder_the_request_names() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/main.ts"), "").unwrap();
        let services = Services::new(dir.path().join("cache"));
        let request = Request::parse(
            "complete_path",
            json!({ "root": dir.path(), "query": "src/ma" }),
        )
        .unwrap();
        let items = services.serve(request).await.unwrap();
        assert_eq!(items[0]["insertText"], "@src/main.ts");
    }

    #[tokio::test]
    async fn a_path_written_without_its_folder_is_found_under_the_folder_named() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/b.ts"), "").unwrap();
        let services = Services::new(dir.path().join("cache"));
        let request =
            Request::parse("find_files", json!({ "root": dir.path(), "path": "b.ts" })).unwrap();
        let found = services.serve(request).await.unwrap();
        assert_eq!(
            found,
            json!([dir.path().join("src/b.ts").to_string_lossy()])
        );
    }

    #[tokio::test]
    async fn only_a_web_or_mail_link_is_opened() {
        let services = Services::new("/nowhere");
        let request = Request::parse("open_link", json!({ "url": "file:///etc/passwd" })).unwrap();
        assert!(services.serve(request).await.is_err());
    }
}
