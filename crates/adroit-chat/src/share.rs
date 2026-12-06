//! The system's share sheet (AirDrop, Mail, Messages and the rest), where
//! the system has one the program can show: on macOS, `NSSharingServicePicker`.

use std::path::Path;

/// The share sheet's place: a rectangle in the window's content, in CSS
/// pixels from its top left, as the page measures the button it was asked from.
#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Anchor {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Whether this system has a share sheet the program shows.
pub const AVAILABLE: bool = cfg!(target_os = "macos");

/// Offers the file at `path` to the share sheet, next to `anchor` in `window`.
#[cfg(target_os = "macos")]
pub fn share<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    path: &Path,
    anchor: Anchor,
) -> Result<(), String> {
    // The view crosses to the main thread as a number: AppKit is used there only.
    let view = window.ns_view().map_err(|error| error.to_string())? as usize;
    let path = path.to_owned();
    window
        .run_on_main_thread(move || macos::show(view, &path, anchor))
        .map_err(|error| error.to_string())
}

/// Offers the file at `path` to the share sheet; there is none on this system.
#[cfg(not(target_os = "macos"))]
pub fn share<R: tauri::Runtime>(
    _window: &tauri::WebviewWindow<R>,
    _path: &Path,
    _anchor: Anchor,
) -> Result<(), String> {
    Err("this system has no share sheet".into())
}

#[cfg(target_os = "macos")]
mod macos {
    use std::cell::RefCell;
    use std::path::Path;

    use objc2::rc::Retained;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSSharingServicePicker, NSView};
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSRectEdge, NSSize, NSString, NSURL};

    use super::Anchor;

    thread_local! {
        /// The picker on screen: AppKit does not keep it alive while it is shown.
        static SHOWN: RefCell<Option<Retained<NSSharingServicePicker>>> = const { RefCell::new(None) };
    }

    /// Shows the picker for `path` next to `anchor` in `view` (an `NSView *`).
    pub fn show(view: usize, path: &Path, anchor: Anchor) {
        let Some(_main) = MainThreadMarker::new() else {
            return;
        };
        // SAFETY: `view` is the window's content view, which outlives this call
        // on the main thread, where it was taken from.
        let view: &NSView = unsafe { &*(view as *const NSView) };
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        let items =
            NSArray::from_retained_slice(&[Retained::into_super(Retained::into_super(url))]);
        // SAFETY: the items are NSURLs, which the picker takes.
        let picker = unsafe {
            NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items)
        };
        let bounds = view.bounds();
        let y = if view.isFlipped() {
            anchor.y
        } else {
            bounds.size.height - anchor.y - anchor.height
        };
        let rect = NSRect::new(
            NSPoint::new(anchor.x, y),
            NSSize::new(anchor.width, anchor.height),
        );
        picker.showRelativeToRect_ofView_preferredEdge(rect, view, NSRectEdge::MinY);
        SHOWN.with(|shown| *shown.borrow_mut() = Some(picker));
    }
}
