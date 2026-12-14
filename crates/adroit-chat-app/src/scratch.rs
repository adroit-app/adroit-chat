//! The scratch folder: where a session starts when no folder is chosen.

use std::io;
use std::path::{Path, PathBuf};

use crate::folders;
use crate::set_up::folders::Folders;

/// The scratch folder `settings` name, written whole or from `home`; else
/// `default`, the app's own.
pub fn folder_of(
    settings: &Folders,
    home: Option<&Path>,
    default: Option<PathBuf>,
) -> Option<PathBuf> {
    match &settings.scratch {
        Some(path) => Some(folders::expanded(&path.to_string_lossy(), home)),
        None => default,
    }
}

/// The scratch folder as the settings are now, not yet made.
pub fn folder() -> Option<PathBuf> {
    folder_of(
        &crate::shared::start().folders,
        dirs::home_dir().as_deref(),
        crate::set_up::paths::scratch_folder(),
    )
}

/// The scratch folder, made when it is not there yet: readable by the user
/// alone, as what an agent writes there is no one else's.
pub fn ready() -> io::Result<PathBuf> {
    let path = folder().ok_or_else(|| io::Error::other("no scratch folder on this machine"))?;
    make(&path)?;
    Ok(path)
}

/// Makes `path` when it is not there, and leaves one there as it is.
fn make(path: &Path) -> io::Result<()> {
    if !path.is_absolute() {
        return Err(io::Error::other(format!(
            "the scratch folder {} is not written whole",
            path.display()
        )));
    }
    if path.is_dir() {
        return Ok(());
    }
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn the_folder_the_settings_name_is_taken_before_the_app_s_own() {
        let own = Some(PathBuf::from("/data/adroit-chat/scratch"));
        let home = Some(Path::new("/home/me"));
        assert_eq!(folder_of(&Folders::default(), home, own.clone()), own);
        let named = Folders {
            scratch: Some("~/play".into()),
            ..Folders::default()
        };
        assert_eq!(
            folder_of(&named, home, own),
            Some(PathBuf::from("/home/me/play"))
        );
    }

    #[test]
    fn a_folder_not_there_is_made_for_the_user_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a/scratch");
        make(&path).unwrap();
        assert!(path.is_dir());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o700);
        }
    }

    #[test]
    fn a_folder_there_is_left_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let open = std::fs::Permissions::from_mode(0o755);
            std::fs::set_permissions(dir.path(), open).unwrap();
        }
        make(dir.path()).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.path()).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o755);
        }
    }

    #[test]
    fn a_folder_not_written_whole_is_not_made() {
        assert!(make(Path::new("relative/scratch")).is_err());
        assert!(make(Path::new(".")).is_err());
    }
}
