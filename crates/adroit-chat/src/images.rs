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

/// Where under the page's origin the images the agent's Markdown names on
/// disk are served, each at its absolute path, percent-encoded.
pub const LOCAL_IMAGE_PATH: &str = "/local-image/";

/// The bytes and media type of the image `url_path` names under
/// [`LOCAL_IMAGE_PATH`]; the HTTP status to answer with when there is none:
/// 403 for anything but an image file at an absolute path, 404 for one
/// that cannot be read.
pub fn local_image(url_path: &str) -> Result<(Vec<u8>, &'static str), u16> {
    let encoded = url_path.strip_prefix(LOCAL_IMAGE_PATH).ok_or(404u16)?;
    let path = percent_decoded(encoded).ok_or(403u16)?;
    let path = Path::new(&path);
    if !path.is_absolute() {
        return Err(403);
    }
    let mime_type = shown_mime_type(path).ok_or(403u16)?;
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_file() && meta.len() <= MAX_BYTES => {}
        _ => return Err(404),
    }
    let bytes = std::fs::read(path).map_err(|_| 404u16)?;
    Ok((bytes, mime_type))
}

/// The media type of an image the page shows, by its extension: those the
/// agent takes, and SVG.
fn shown_mime_type(path: &Path) -> Option<&'static str> {
    mime_type(path).or_else(|| {
        let ext = path.extension()?.to_str()?;
        ext.eq_ignore_ascii_case("svg").then_some("image/svg+xml")
    })
}

/// `text` with each `%XX` read as the byte it names; none when that is no UTF-8.
fn percent_decoded(text: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.as_bytes();
    while let Some((&byte, tail)) = rest.split_first() {
        match (byte, tail) {
            (b'%', [high, low, tail @ ..]) => {
                let hex = std::str::from_utf8(&[*high, *low]).ok()?.to_owned();
                bytes.push(u8::from_str_radix(&hex, 16).ok()?);
                rest = tail;
            }
            _ => {
                bytes.push(byte);
                rest = tail;
            }
        }
    }
    String::from_utf8(bytes).ok()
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
    fn a_local_image_is_served_by_its_percent_encoded_absolute_path() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a shot.svg");
        std::fs::write(&path, b"<svg/>").unwrap();
        let url = format!(
            "{LOCAL_IMAGE_PATH}{}",
            path.display()
                .to_string()
                .replace('/', "%2F")
                .replace(' ', "%20")
        );
        assert_eq!(local_image(&url), Ok((b"<svg/>".to_vec(), "image/svg+xml")));
    }

    #[test]
    fn only_an_image_file_at_an_absolute_path_is_served() {
        let dir = tempfile::tempdir().unwrap();
        let notes = dir.path().join("notes.txt");
        std::fs::write(&notes, b"secret").unwrap();
        let served = |path: &str| local_image(&format!("{LOCAL_IMAGE_PATH}{path}"));
        assert_eq!(served(&notes.display().to_string()), Err(403));
        assert_eq!(served("relative.png"), Err(403));
        assert_eq!(served("%2Fno%2Fsuch.png"), Err(404));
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
