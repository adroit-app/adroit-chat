//! The requests the Chat's page makes of its host — paths under a folder,
//! opening a file or a link, images to attach, the clipboard, the share
//! sheet — served wherever the host serves them: a Tauri plugin in-process,
//! or a server over a connection of its own. Requests are named and carry
//! their arguments as `@adroit-app/chat-core/host` sends them.
//!
//! Path requests ([`Request::is_path`]) are answered where the files are,
//! by [`serve_path`] alone where the user is elsewhere; the rest are
//! answered where the user is, by [`Services::serve`].
//!
//! What the host does with windows of its own (a viewer for an image) and
//! the session itself are not requests here.

#[cfg(feature = "window")]
mod window;

use std::path::PathBuf;
use std::time::Duration;

use raw_window_handle::{HasDisplayHandle, HasWindowHandle};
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

/// The names of the requests, as the page sends them: what a host lets the
/// page call.
pub const REQUESTS: &[&str] = &[
    "complete_path",
    "existing_files",
    "find_files",
    "open_location",
    "open_link",
    "image_open",
    "image_reveal",
    "pick_images",
    "image_actions",
    "image_share",
    "copy_image",
    "copy_text",
];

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
    /// Images the user chooses to attach in the system's file dialog.
    PickImages {},
    /// What the system does with an image the page shows, beyond what the
    /// page does itself.
    ImageActions {},
    /// Offers an image the page shows to the system's share sheet, next to
    /// `anchor` in the page's window.
    ImageShare { image: ShownImage, anchor: Anchor },
    /// Puts an image on the clipboard: `rgba`, base64 of its rows of RGBA,
    /// top first, `width` by `height`.
    CopyImage {
        width: usize,
        height: usize,
        rgba: String,
    },
    /// Puts `text` on the clipboard.
    CopyText { text: String },
}

impl Request {
    /// The request named `command` with `args`, as the page sends them; one
    /// this module does not serve is refused.
    pub fn parse(command: impl AsRef<str>, args: Value) -> Result<Self, UiError> {
        let command = command.as_ref();
        let args = if args.is_null() {
            Value::Object(Default::default())
        } else {
            args
        };
        serde_json::from_value(serde_json::json!({ "command": command, "args": args }))
            .map_err(|error| UiError::invalid(format!("{command}: {error}")))
    }

    /// Whether the request only reads paths, and so is answered where the
    /// files are; every other request acts for the user and is answered
    /// where the user is.
    pub fn is_path(&self) -> bool {
        // No wildcard arm: a request added later must be classified here.
        match self {
            Self::CompletePath { .. } | Self::ExistingFiles { .. } | Self::FindFiles { .. } => true,
            Self::OpenLocation { .. }
            | Self::OpenLink { .. }
            | Self::ImageOpen { .. }
            | Self::ImageReveal { .. }
            | Self::PickImages {}
            | Self::ImageActions {}
            | Self::ImageShare { .. }
            | Self::CopyImage { .. }
            | Self::CopyText { .. } => false,
        }
    }
}

/// Answers a path request as the page reads the answer, with no image
/// cache and no window; every other request is refused unserved.
pub async fn serve_path(request: Request) -> Result<Value, UiError> {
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
        Request::ExistingFiles { paths } => {
            json(blocking(move || crate::paths::existing(paths)).await?)
        }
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
        _ => Err(UiError::invalid("not a path request")),
    }
}

/// The share sheet's place: a rectangle in the page's window, in CSS
/// pixels from its top left, as the page measures the button it was asked from.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct Anchor {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The window the page that made a request is in, for the requests that
/// need one: the file dialog in front of it, the share sheet in it. Any
/// window `raw-window-handle` reaches is one: Tauri's, winit's and others.
pub trait PageWindow: HasWindowHandle + HasDisplayHandle + Sync {}

impl<T: HasWindowHandle + HasDisplayHandle + Sync + ?Sized> PageWindow for T {}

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

    /// Answers `request` as the page reads the answer, for the page in
    /// `window`. Without a window the file dialog stands on its own and no
    /// image is shared.
    pub async fn serve(
        &self,
        request: Request,
        window: Option<&dyn PageWindow>,
    ) -> Result<Value, UiError> {
        match request {
            Request::CompletePath { .. }
            | Request::ExistingFiles { .. }
            | Request::FindFiles { .. } => serve_path(request).await,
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
            Request::PickImages {}
            | Request::ImageActions {}
            | Request::ImageShare { .. }
            | Request::CopyImage { .. }
            | Request::CopyText { .. } => self.beside(request, window).await,
        }
    }

    #[cfg(feature = "window")]
    async fn beside(
        &self,
        request: Request,
        window: Option<&dyn PageWindow>,
    ) -> Result<Value, UiError> {
        window::serve(self, request, window).await
    }

    /// Without the `window` feature this host serves nothing beside a window,
    /// as a server away from the user would not: it has no share sheet, and
    /// the rest is refused.
    #[cfg(not(feature = "window"))]
    async fn beside(
        &self,
        request: Request,
        _window: Option<&dyn PageWindow>,
    ) -> Result<Value, UiError> {
        match request {
            Request::ImageActions {} => Ok(serde_json::json!({ "share": false })),
            _ => Err(UiError::invalid(
                "this host serves no request beside a window",
            )),
        }
    }

    /// The file `image` is, kept in the cache when it has none of its own.
    pub fn image_file(&self, image: &ShownImage) -> Result<PathBuf, UiError> {
        crate::images::file_of(image, &self.image_cache).map_err(UiError::invalid)
    }
}

/// Looking at the disk blocks; it runs off the runtime's threads.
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
    fn the_window_side_requests_carry_their_arguments_as_the_page_sends_them() {
        assert_eq!(
            Request::parse("pick_images", Value::Null).unwrap(),
            Request::PickImages {}
        );
        assert_eq!(
            Request::parse("image_actions", json!({})).unwrap(),
            Request::ImageActions {}
        );
        assert_eq!(
            Request::parse(
                "copy_image",
                json!({ "width": 1, "height": 1, "rgba": "AAAAAA==" })
            )
            .unwrap(),
            Request::CopyImage {
                width: 1,
                height: 1,
                rgba: "AAAAAA==".into(),
            }
        );
        assert_eq!(
            Request::parse("copy_text", json!({ "text": "hi" })).unwrap(),
            Request::CopyText { text: "hi".into() }
        );
        assert_eq!(
            Request::parse(
                "image_share",
                json!({
                    "image": { "data": "AAAA", "mimeType": "image/png" },
                    "anchor": { "x": 1.0, "y": 2.0, "width": 3.0, "height": 4.0 },
                })
            )
            .unwrap(),
            Request::ImageShare {
                image: ShownImage {
                    data: Some("AAAA".into()),
                    mime_type: Some("image/png".into()),
                    ..ShownImage::default()
                },
                anchor: Anchor {
                    x: 1.0,
                    y: 2.0,
                    width: 3.0,
                    height: 4.0,
                },
            }
        );
    }

    #[test]
    fn every_request_named_is_one_this_module_serves() {
        for name in REQUESTS {
            let refused = Request::parse(name, json!({ "unknown": true }));
            if let Err(error) = refused {
                assert!(!error.message.contains("unknown variant"), "{name}");
            }
        }
    }

    #[test]
    fn what_the_host_does_with_its_own_windows_or_the_session_is_not_a_request_here() {
        for command in ["open_image", "image", "prompt", "session"] {
            assert!(Request::parse(command, json!({})).is_err(), "{command}");
        }
    }

    #[cfg(not(feature = "window"))]
    #[tokio::test]
    async fn without_the_window_feature_nothing_is_served_beside_a_window() {
        let services = Services::new("/nowhere");
        let answer = services
            .serve(Request::ImageActions {}, None)
            .await
            .unwrap();
        assert_eq!(answer, json!({ "share": false }));
        for request in [
            Request::PickImages {},
            Request::CopyText { text: "hi".into() },
        ] {
            assert!(services.serve(request, None).await.is_err());
        }
    }

    #[cfg(feature = "window")]
    #[tokio::test]
    async fn the_host_says_whether_the_system_has_a_share_sheet() {
        let answer = Services::new("/nowhere")
            .serve(Request::ImageActions {}, None)
            .await
            .unwrap();
        assert_eq!(answer, json!({ "share": cfg!(target_os = "macos") }));
    }

    #[cfg(feature = "window")]
    #[tokio::test]
    async fn an_image_is_shared_only_from_a_window() {
        let request = Request::ImageShare {
            image: ShownImage {
                data: Some("AAAA".into()),
                mime_type: Some("image/png".into()),
                ..ShownImage::default()
            },
            anchor: Anchor {
                x: 0.0,
                y: 0.0,
                width: 1.0,
                height: 1.0,
            },
        };
        let dir = tempfile::tempdir().unwrap();
        assert!(
            Services::new(dir.path())
                .serve(request, None)
                .await
                .is_err()
        );
    }

    #[cfg(feature = "window")]
    #[tokio::test]
    async fn an_image_whose_bytes_are_not_its_size_is_not_copied() {
        let request = Request::CopyImage {
            width: 2,
            height: 2,
            rgba: "AAAAAA==".into(),
        };
        let error = Services::new("/nowhere")
            .serve(request, None)
            .await
            .unwrap_err();
        assert!(
            error.message.contains("no 2 by 2 image"),
            "{}",
            error.message
        );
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
        let items = services.serve(request, None).await.unwrap();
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
        let found = services.serve(request, None).await.unwrap();
        assert_eq!(
            found,
            json!([dir.path().join("src/b.ts").to_string_lossy()])
        );
    }

    fn shown_image() -> ShownImage {
        ShownImage {
            data: Some("AAAA".into()),
            mime_type: Some("image/png".into()),
            ..ShownImage::default()
        }
    }

    #[test]
    fn only_the_requests_that_read_paths_are_path_requests() {
        let path_requests = [
            Request::CompletePath {
                root: "/work".into(),
                query: String::new(),
                hidden: None,
            },
            Request::ExistingFiles { paths: vec![] },
            Request::FindFiles {
                root: "/work".into(),
                path: "a.ts".into(),
            },
        ];
        let others = [
            Request::OpenLocation {
                path: "/work/a.ts".into(),
            },
            Request::OpenLink {
                url: "https://example.com".into(),
            },
            Request::ImageOpen {
                image: shown_image(),
            },
            Request::ImageReveal {
                image: shown_image(),
            },
            Request::PickImages {},
            Request::ImageActions {},
            Request::ImageShare {
                image: shown_image(),
                anchor: Anchor {
                    x: 0.0,
                    y: 0.0,
                    width: 1.0,
                    height: 1.0,
                },
            },
            Request::CopyImage {
                width: 1,
                height: 1,
                rgba: "AAAAAA==".into(),
            },
            Request::CopyText { text: "hi".into() },
        ];
        assert_eq!(path_requests.len() + others.len(), REQUESTS.len());
        for request in path_requests {
            assert!(request.is_path(), "{request:?}");
        }
        for request in others {
            assert!(!request.is_path(), "{request:?}");
        }
    }

    #[tokio::test]
    async fn path_requests_are_served_without_an_image_cache() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.ts"), "").unwrap();
        let file = dir.path().join("a.ts").to_string_lossy().into_owned();
        let request = Request::parse("existing_files", json!({ "paths": [file] })).unwrap();
        assert_eq!(serve_path(request).await.unwrap(), json!([file]));
    }

    #[tokio::test]
    async fn serving_path_requests_alone_refuses_every_other_request() {
        for request in [
            Request::ImageActions {},
            Request::CopyText { text: "hi".into() },
            Request::OpenLink {
                url: "https://example.com".into(),
            },
        ] {
            let error = serve_path(request.clone()).await.unwrap_err();
            assert!(
                error.message.contains("not a path request"),
                "{request:?}: {}",
                error.message
            );
        }
    }

    #[tokio::test]
    async fn only_a_web_or_mail_link_is_opened() {
        let services = Services::new("/nowhere");
        let request = Request::parse("open_link", json!({ "url": "file:///etc/passwd" })).unwrap();
        assert!(services.serve(request, None).await.is_err());
    }
}
