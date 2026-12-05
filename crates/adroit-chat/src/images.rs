//! Images the user attaches from the host's file dialog, as the Chat's page
//! takes them: the file's name, its media type and its bytes in base64.

use std::path::Path;

use base64::Engine;
use serde::Serialize;

/// The largest file the dialog attaches; the page scales an image down
/// before it is sent, but reads it whole first.
pub const MAX_BYTES: u64 = 32 * 1024 * 1024;

/// An image file, read for the page.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageFile {
    pub name: String,
    pub mime_type: String,
    /// Base64 of the file's bytes.
    pub data: String,
}

/// The media type of an image file the agent can take, by its extension.
pub fn mime_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

/// The image at `path`; why not, when it is no image the agent takes or too large.
pub fn read(path: &Path) -> Result<ImageFile, String> {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string());
    let mime_type = mime_type(path).ok_or_else(|| {
        format!("{name} is not an image the agent can take: PNG, JPEG, GIF or WebP")
    })?;
    let size = std::fs::metadata(path)
        .map_err(|error| format!("{name}: {error}"))?
        .len();
    if size > MAX_BYTES {
        return Err(format!(
            "{name} is larger than {} MB",
            MAX_BYTES / 1024 / 1024
        ));
    }
    let bytes = std::fs::read(path).map_err(|error| format!("{name}: {error}"))?;
    Ok(ImageFile {
        name,
        mime_type: mime_type.into(),
        data: base64::engine::general_purpose::STANDARD.encode(bytes),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_image_is_read_with_its_name_and_type() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Shot.PNG");
        std::fs::write(&path, [1u8, 2, 3]).unwrap();
        assert_eq!(
            read(&path).unwrap(),
            ImageFile {
                name: "Shot.PNG".into(),
                mime_type: "image/png".into(),
                data: "AQID".into(),
            }
        );
    }

    #[test]
    fn a_file_that_is_no_image_the_agent_takes_is_refused_by_name() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("notes.pdf");
        std::fs::write(&path, b"%PDF").unwrap();
        assert_eq!(
            read(&path).unwrap_err(),
            "notes.pdf is not an image the agent can take: PNG, JPEG, GIF or WebP"
        );
    }

    #[test]
    fn the_four_kinds_are_known_by_their_extensions() {
        assert_eq!(mime_type(Path::new("a.jpeg")), Some("image/jpeg"));
        assert_eq!(mime_type(Path::new("a.JPG")), Some("image/jpeg"));
        assert_eq!(mime_type(Path::new("a.gif")), Some("image/gif"));
        assert_eq!(mime_type(Path::new("a.webp")), Some("image/webp"));
        assert_eq!(mime_type(Path::new("a.svg")), None);
    }
}
