//! The system's file dialog, in front of the page's window: files to open,
//! or a folder.
//!
//! On macOS the panel is AppKit's `NSOpenPanel`, made here rather than by
//! `rfd`: AppKit answers `nil` when it cannot make one (its out-of-process
//! panel service failed), and `rfd` takes that for a panel and aborts the
//! process. Here that is [`Unopened`], for the host to tell the user.
//! Elsewhere the dialog is `rfd`'s.

use std::path::{Path, PathBuf};

use crate::host::PageWindow;

/// The system could not show the file dialog.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Unopened;

impl std::fmt::Display for Unopened {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("macOS could not open the file dialog")
    }
}

impl std::error::Error for Unopened {}

/// What the dialog asks the user for.
#[derive(Clone, Debug)]
struct Ask {
    title: String,
    /// The kind of file offered, by its name and extensions; every file when none.
    filter: Option<(String, Vec<String>)>,
    /// A folder rather than files.
    folder: bool,
    /// The folder the dialog opens in.
    from: Option<PathBuf>,
}

/// The files the user chooses in the system's file dialog, as many as they
/// like, of `filter` (its name and extensions) when one is given; none when
/// they cancel.
pub async fn pick_files(
    window: Option<&dyn PageWindow>,
    title: impl Into<String>,
    filter: Option<(&str, &[&str])>,
) -> Result<Vec<PathBuf>, Unopened> {
    let ask = Ask {
        title: title.into(),
        filter: filter.map(|(name, extensions)| {
            (
                name.to_owned(),
                extensions.iter().map(|e| (*e).to_owned()).collect(),
            )
        }),
        folder: false,
        from: None,
    };
    pick(ask, window).await
}

/// The folder the user chooses in the system's file dialog, opened in
/// `from`; none when they cancel.
pub async fn pick_folder(
    window: Option<&dyn PageWindow>,
    title: impl Into<String>,
    from: Option<&Path>,
) -> Result<Option<PathBuf>, Unopened> {
    let ask = Ask {
        title: title.into(),
        filter: None,
        folder: true,
        from: from.map(Path::to_owned),
    };
    Ok(pick(ask, window).await?.into_iter().next())
}

#[cfg(target_os = "macos")]
use macos::pick;

#[cfg(not(target_os = "macos"))]
async fn pick(ask: Ask, window: Option<&dyn PageWindow>) -> Result<Vec<PathBuf>, Unopened> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title(&ask.title);
    if let Some((name, extensions)) = &ask.filter {
        dialog = dialog.add_filter(name, extensions.as_slice());
    }
    if let Some(from) = &ask.from {
        dialog = dialog.set_directory(from);
    }
    if let Some(window) = window {
        dialog = dialog.set_parent(&window);
    }
    let chosen = if ask.folder {
        dialog.pick_folder().await.into_iter().collect()
    } else {
        dialog.pick_files().await.unwrap_or_default()
    };
    Ok(chosen.iter().map(|file| file.path().to_owned()).collect())
}

/// AppKit's answers when an open panel closes: `NSModalResponseOK`, and
/// `NSModalResponseAbort` for a panel that failed to display; any other,
/// `NSModalResponseCancel` among them, chose nothing.
#[cfg(any(target_os = "macos", test))]
mod response {
    pub const OK: isize = 1;
    pub const ABORT: isize = -1001;
}

/// The panel AppKit made, or [`Unopened`] for the `nil` it answers when it
/// cannot make one.
#[cfg(any(target_os = "macos", test))]
fn opened<P>(panel: Option<P>) -> Result<P, Unopened> {
    panel.ok_or(Unopened)
}

/// What the user chose, as the panel closed with `response`: what `chosen`
/// reads once they accepted, nothing once they cancelled, and [`Unopened`]
/// for a panel that never displayed.
#[cfg(any(target_os = "macos", test))]
fn answered(
    response: isize,
    chosen: impl FnOnce() -> Vec<PathBuf>,
) -> Result<Vec<PathBuf>, Unopened> {
    match response {
        response::OK => Ok(chosen()),
        response::ABORT => Err(Unopened),
        _ => Ok(Vec::new()),
    }
}

/// Where the panel shows, given the window it was asked in front of, if any,
/// and whether that window is still there once AppKit gets to it: a sheet on
/// it, a panel of its own when none was asked, and [`Unopened`] when it has
/// closed since, for nobody is left to choose.
#[cfg(any(target_os = "macos", test))]
fn sheet_on<W>(asked: Option<Option<W>>) -> Result<Option<W>, Unopened> {
    match asked {
        None => Ok(None),
        Some(window) => window.map(Some).ok_or(Unopened),
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::cell::Cell;
    use std::path::PathBuf;

    use block2::RcBlock;
    use dispatch2::DispatchQueue;
    use objc2::rc::Retained;
    use objc2::{ClassType, MainThreadMarker, msg_send};
    use objc2_app_kit::{NSModalResponse, NSOpenPanel, NSView};
    use objc2_foundation::{NSArray, NSString, NSURL};
    use objc2_uniform_type_identifiers::UTType;
    use raw_window_handle::RawWindowHandle;
    use tokio::sync::oneshot;

    use super::{Ask, Unopened, answered, opened, sheet_on};
    use crate::host::PageWindow;

    pub(super) async fn pick(
        ask: Ask,
        window: Option<&dyn PageWindow>,
    ) -> Result<Vec<PathBuf>, Unopened> {
        // The view is taken on the main thread, where AppKit closes windows,
        // so it cannot be freed between reading the handle and retaining it.
        let view = window.map(|window| on_main(|| held(window)));
        let (answer, answered) = oneshot::channel();
        DispatchQueue::main().exec_async(move || show(&ask, view, answer));
        // Dropped unanswered, the panel never closed as a panel does.
        answered.await.unwrap_or(Err(Unopened))
    }

    /// What `work` answers, run on the main thread.
    fn on_main<R: Send>(work: impl Send + FnOnce() -> R) -> R {
        if MainThreadMarker::new().is_some() {
            return work();
        }
        let mut answer = None;
        DispatchQueue::main().exec_sync(|| answer = Some(work()));
        answer.expect("dispatch_sync returns once the work has run")
    }

    /// The page's view, carried to the main thread: retained rather than its
    /// address, since the window may close before AppKit gets to it.
    struct Held(Retained<NSView>);

    // SAFETY: retain and release are atomic on any thread, and the view is
    // read, and released, only on the main thread, in `show`.
    unsafe impl Send for Held {}

    /// The view of `window`, retained; none when its handle is gone.
    fn held(window: &dyn PageWindow) -> Option<Held> {
        match window.window_handle().ok()?.as_raw() {
            // SAFETY: on the main thread the handle's view is alive until this
            // returns, and retaining it keeps it so.
            RawWindowHandle::AppKit(handle) => {
                unsafe { Retained::retain(handle.ns_view.as_ptr().cast::<NSView>()) }.map(Held)
            }
            _ => None,
        }
    }

    type Answer = oneshot::Sender<Result<Vec<PathBuf>, Unopened>>;

    /// Shows the panel `ask` asks for: a sheet on the window of `view`, or a
    /// window of its own when none was asked. `answer` gets what the user
    /// chose once it closes.
    fn show(ask: &Ask, view: Option<Option<Held>>, answer: Answer) {
        let Some(_main) = MainThreadMarker::new() else {
            let _ = answer.send(Err(Unopened));
            return;
        };
        let parent = match sheet_on(view.map(|view| {
            view.and_then(|Held(view)| view.window())
                .filter(|window| window.isVisible())
        })) {
            Ok(parent) => parent,
            Err(unopened) => {
                let _ = answer.send(Err(unopened));
                return;
            }
        };
        // SAFETY: `+[NSOpenPanel openPanel]` takes nothing and answers an
        // autoreleased panel, or nil, which the `Option` receives.
        let panel: Option<Retained<NSOpenPanel>> =
            unsafe { msg_send![NSOpenPanel::class(), openPanel] };
        let panel = match opened(panel) {
            Ok(panel) => panel,
            Err(unopened) => {
                let _ = answer.send(Err(unopened));
                return;
            }
        };
        panel.setMessage(Some(&NSString::from_str(&ask.title)));
        if let Some((_, extensions)) = &ask.filter {
            let types: Vec<Retained<UTType>> = extensions
                .iter()
                .filter_map(|extension| {
                    UTType::typeWithFilenameExtension(&NSString::from_str(extension))
                })
                .collect();
            panel.setAllowedContentTypes(&NSArray::from_retained_slice(&types));
        }
        if let Some(from) = &ask.from {
            let url = NSURL::fileURLWithPath_isDirectory(
                &NSString::from_str(&from.to_string_lossy()),
                true,
            );
            panel.setDirectoryURL(Some(&url));
        }
        panel.setCanChooseFiles(!ask.folder);
        panel.setCanChooseDirectories(ask.folder);
        panel.setCanCreateDirectories(ask.folder);
        panel.setAllowsMultipleSelection(!ask.folder);

        // Each is taken once, at the one answer, so the handler keeps
        // neither the panel nor the channel alive after it.
        let shown = Cell::new(Some(panel.clone()));
        let answer = Cell::new(Some(answer));
        let handler = RcBlock::new(move |response: NSModalResponse| {
            let (Some(panel), Some(answer)) = (shown.take(), answer.take()) else {
                return;
            };
            let _ = answer.send(answered(response, || paths(&panel)));
        });
        match parent {
            Some(window) => panel.beginSheetModalForWindow_completionHandler(&window, &handler),
            None => panel.beginWithCompletionHandler(&handler),
        }
    }

    fn paths(panel: &NSOpenPanel) -> Vec<PathBuf> {
        panel
            .URLs()
            .iter()
            .filter_map(|url| url.path())
            .map(|path| PathBuf::from(path.to_string()))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    const NS_MODAL_RESPONSE_CANCEL: isize = 0;

    #[test]
    fn the_nil_appkit_answers_for_a_panel_is_a_dialog_it_could_not_open() {
        assert_eq!(opened::<()>(None), Err(Unopened));
    }

    #[test]
    fn a_panel_appkit_made_is_shown() {
        assert_eq!(opened(Some("panel")), Ok("panel"));
    }

    #[test]
    fn a_panel_that_failed_to_display_is_a_dialog_the_system_could_not_open() {
        assert_eq!(
            answered(response::ABORT, || unreachable!("nothing was chosen")),
            Err(Unopened)
        );
    }

    #[test]
    fn a_cancelled_panel_chose_nothing() {
        assert_eq!(
            answered(NS_MODAL_RESPONSE_CANCEL, || unreachable!(
                "nothing was chosen"
            )),
            Ok(Vec::new())
        );
    }

    #[test]
    fn an_accepted_panel_chose_what_it_holds() {
        assert_eq!(
            answered(response::OK, || vec![PathBuf::from("/work/a.png")]),
            Ok(vec![PathBuf::from("/work/a.png")])
        );
    }

    #[test]
    fn a_dialog_asked_without_a_window_is_a_panel_of_its_own() {
        assert_eq!(sheet_on::<()>(None), Ok(None));
    }

    #[test]
    fn a_dialog_asked_in_front_of_a_window_still_open_is_its_sheet() {
        assert_eq!(sheet_on(Some(Some("window"))), Ok(Some("window")));
    }

    #[test]
    fn a_dialog_asked_in_front_of_a_window_closed_since_is_not_opened() {
        assert_eq!(sheet_on::<()>(Some(None)), Err(Unopened));
    }

    #[test]
    fn a_dialog_the_system_could_not_open_says_so() {
        assert_eq!(Unopened.to_string(), "macOS could not open the file dialog");
    }
}
