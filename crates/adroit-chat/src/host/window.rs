//! The requests served beside the page's window, where the user is: the
//! file dialog, the clipboard and the share sheet.

mod share;

use std::borrow::Cow;
use std::path::PathBuf;

use serde_json::Value;

use super::{PageWindow, Request, Services, json};
use crate::bridge::UiError;
use crate::dialog::{self, Unopened};
use crate::images::ImageFile;

/// The image types the file dialog offers to attach.
const PICKED: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];

/// Images the user picked in the file dialog: those read, and why each
/// other could not be, or why the dialog could not open.
#[derive(Debug, PartialEq, serde::Serialize)]
struct Picked {
    images: Vec<ImageFile>,
    refused: Vec<String>,
}

/// Answers one of the requests served beside a window.
pub(super) async fn serve(
    services: &Services,
    request: Request,
    window: Option<&dyn PageWindow>,
) -> Result<Value, UiError> {
    match request {
        Request::PickImages {} => json(pick_images(window).await),
        Request::ImageActions {} => Ok(serde_json::json!({ "share": share::AVAILABLE })),
        Request::ImageShare { image, anchor } => {
            let Some(window) = window else {
                return Err(UiError::invalid("an image is shared from a window"));
            };
            let file = services.image_file(&image)?;
            share::share(window, &file, anchor).map_err(UiError::invalid)?;
            Ok(Value::Null)
        }
        Request::CopyImage {
            width,
            height,
            rgba,
        } => {
            copy_image(width, height, &rgba)?;
            Ok(Value::Null)
        }
        Request::CopyText { text } => {
            arboard::Clipboard::new()
                .and_then(|mut clipboard| clipboard.set_text(text))
                .map_err(|error| UiError::invalid(error.to_string()))?;
            Ok(Value::Null)
        }
        other => Err(UiError::invalid(format!(
            "{other:?} is not served beside a window"
        ))),
    }
}

async fn pick_images(window: Option<&dyn PageWindow>) -> Picked {
    picked(dialog::pick_files(window, "Attach images", Some(("Images", &PICKED))).await)
}

/// The images of the files `chosen` in the dialog, read; a dialog the system
/// could not open is said as refused, for the page to show the user.
fn picked(chosen: Result<Vec<PathBuf>, Unopened>) -> Picked {
    let mut picked = Picked {
        images: Vec::new(),
        refused: Vec::new(),
    };
    match chosen {
        Ok(files) => {
            for file in files {
                match crate::images::read(&file) {
                    Ok(image) => picked.images.push(image),
                    Err(why) => picked.refused.push(why),
                }
            }
        }
        Err(unopened) => picked.refused.push(unopened.to_string()),
    }
    picked
}

fn copy_image(width: usize, height: usize, rgba: &str) -> Result<(), UiError> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(rgba)
        .map_err(|error| UiError::invalid(error.to_string()))?;
    if bytes.len() != width * height * 4 {
        return Err(UiError::invalid(format!(
            "{} bytes are no {width} by {height} image",
            bytes.len()
        )));
    }
    let image = arboard::ImageData {
        width,
        height,
        bytes: Cow::Owned(bytes),
    };
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_image(image))
        .map_err(|error| UiError::invalid(error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn a_dialog_the_system_could_not_open_is_refused_with_why() {
        assert_eq!(
            picked(Err(Unopened)),
            Picked {
                images: Vec::new(),
                refused: vec!["macOS could not open the file dialog".into()],
            }
        );
    }

    #[test]
    fn a_cancelled_dialog_attaches_nothing_and_refuses_nothing() {
        assert_eq!(
            picked(Ok(Vec::new())),
            Picked {
                images: Vec::new(),
                refused: Vec::new(),
            }
        );
    }
}
