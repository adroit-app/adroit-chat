//! The folders the start forms offer, from the sources the settings set.

use std::path::{Path, PathBuf};
use std::time::Duration;

use adroit_chat::agent::expanded;
use serde::{Deserialize, Serialize};

use super::recent::Recent;

/// How long a source command may take.
pub const COMMAND_TIME: Duration = Duration::from_secs(5);

/// How many folders sessions started in are kept unless `recent` says.
pub const RECENT: usize = 20;

/// The folder sources the settings set (`folders`).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folders {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recent: Option<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pinned: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub patterns: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub commands: Vec<Command>,
}

impl Folders {
    /// How many folders sessions started in are kept.
    pub fn recent_kept(&self) -> usize {
        self.recent.unwrap_or(RECENT)
    }
}

/// A command that prints folders.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Command {
    pub name: String,
    pub run: Vec<String>,
}

/// Where a group of folders comes from.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Source {
    Recent,
    Pinned,
    Patterns,
    Command {
        name: String,
    },
    /// The folders an agent has sessions in.
    Sessions,
}

/// A folder offered.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Folder {
    pub path: PathBuf,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// The folders one source offers, or why it offers none.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Group {
    pub source: Source,
    pub folders: Vec<Folder>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure: Option<String>,
}

impl Folder {
    /// `path`, named by its last part.
    pub fn at(path: PathBuf) -> Self {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.display().to_string());
        Self {
            path,
            name,
            description: None,
        }
    }
}

/// The folders `pattern` matches, in path order.
pub fn matching(pattern: impl AsRef<str>, home: Option<&Path>) -> Vec<PathBuf> {
    let pattern = expanded(pattern, home);
    if !pattern.is_absolute() {
        return Vec::new();
    }
    let mut found = vec![PathBuf::new()];
    for part in pattern.components() {
        let part = part.as_os_str().to_string_lossy();
        if !part.contains(['*', '?']) {
            found = found.into_iter().map(|dir| dir.join(&*part)).collect();
            continue;
        }
        found = found
            .into_iter()
            .flat_map(|dir| {
                let entries = std::fs::read_dir(&dir).into_iter().flatten().flatten();
                entries
                    .filter(|entry| entry.path().is_dir())
                    .filter(|entry| {
                        let name = entry.file_name().to_string_lossy().into_owned();
                        (part.starts_with('.') || !name.starts_with('.')) && glob(&part, &name)
                    })
                    .map(|entry| entry.path())
                    .collect::<Vec<_>>()
            })
            .collect();
    }
    found.retain(|path| path.is_dir());
    found.sort();
    found
}

/// Whether `name` matches `pattern`, where `*` is any run of characters
/// and `?` any one.
fn glob(pattern: &str, name: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let name: Vec<char> = name.chars().collect();
    let (mut p, mut n) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while n < name.len() {
        match pattern.get(p) {
            Some('*') => {
                star = Some((p, n));
                p += 1;
            }
            Some(&c) if c == '?' || c == name[n] => {
                p += 1;
                n += 1;
            }
            _ => match star {
                Some((sp, sn)) => {
                    p = sp + 1;
                    n = sn + 1;
                    star = Some((sp, sn + 1));
                }
                None => return false,
            },
        }
    }
    pattern[p..].iter().all(|&c| c == '*')
}

/// The folders `output`, what a source command printed, names, relative
/// paths and lines that name none left out.
pub fn printed(output: impl AsRef<str>, home: Option<&Path>) -> Vec<Folder> {
    #[derive(Deserialize)]
    struct Printed {
        path: String,
        name: Option<String>,
        description: Option<String>,
    }
    output
        .as_ref()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter_map(|line| {
            let (path, name, description) = match serde_json::from_str::<Printed>(line) {
                Ok(printed) => (printed.path, printed.name, printed.description),
                Err(_) if line.starts_with('{') => return None,
                Err(_) => (line.to_string(), None, None),
            };
            let path = expanded(path, home);
            if !path.is_absolute() {
                return None;
            }
            let mut folder = Folder::at(path);
            folder.name = name.unwrap_or(folder.name);
            folder.description = description;
            Some(folder)
        })
        .collect()
}

/// Runs `command` in `home` and reads the folders it prints, within `time`.
pub fn run(command: &Command, home: Option<&Path>, time: Duration) -> Result<Vec<Folder>, String> {
    use std::io::Read;
    use std::process::Stdio;

    let (program, args) = command.run.split_first().ok_or("no command to run")?;
    let mut child = {
        let mut process = std::process::Command::new(expanded(program, home));
        process
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(home) = home {
            process.current_dir(home);
        }
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut process, 0);
        process.spawn().map_err(|error| error.to_string())?
    };
    let end = |child: &mut std::process::Child| {
        // What the command started ends with it, so nothing it left running
        // keeps its pipes, and the threads reading them, open.
        #[cfg(unix)]
        if let Ok(group) = i32::try_from(child.id()) {
            // SAFETY: the group is the one the command was started in.
            unsafe { libc::kill(-group, libc::SIGKILL) };
        }
        let _ = child.kill();
        let _ = child.wait();
    };
    // A program the command leaves running may hold its pipes open after it
    // exits, so the output is waited for until the same deadline, not joined.
    let reader = |pipe: Option<Box<dyn Read + Send>>| {
        let (sender, receiver) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut pipe) = pipe {
                let _ = pipe.read_to_string(&mut text);
            }
            let _ = sender.send(text);
        });
        receiver
    };
    let stdout = reader(
        child
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let stderr = reader(
        child
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    // Once the group has ended, its pipes close and stderr is there at once.
    let last_error = || {
        let errors = stderr
            .recv_timeout(Duration::from_millis(200))
            .unwrap_or_default();
        errors
            .lines()
            .map(str::trim)
            .rfind(|line| !line.is_empty())
            .map(str::to_string)
    };
    let late = |last: Option<String>| {
        let late = format!(
            "{} did not finish in {} seconds",
            command.name,
            time.as_secs_f32()
        );
        last.map_or_else(|| late.clone(), |last| format!("{late}: {last}"))
    };
    let deadline = std::time::Instant::now() + time;
    let status = loop {
        match child.try_wait().map_err(|error| error.to_string())? {
            Some(status) => break status,
            None if std::time::Instant::now() >= deadline => {
                end(&mut child);
                return Err(late(last_error()));
            }
            None => std::thread::sleep(Duration::from_millis(10)),
        }
    };
    let left = deadline.saturating_duration_since(std::time::Instant::now());
    let output = stdout.recv_timeout(left);
    end(&mut child);
    let Ok(output) = output else {
        return Err(late(last_error()));
    };
    if !status.success() {
        return Err(last_error().unwrap_or_else(|| status.to_string()));
    }
    Ok(printed(output, home))
}

/// The groups the sources offer, the commands run side by side.
pub fn offered(
    folders: &Folders,
    recent: &[Recent],
    home: Option<&Path>,
    time: Duration,
) -> Vec<Group> {
    let group = |source, folders| Group {
        source,
        folders,
        failure: None,
    };
    let mut groups = vec![
        group(
            Source::Recent,
            recent
                .iter()
                .map(|recent| Folder::at(recent.cwd.clone()))
                .collect(),
        ),
        group(
            Source::Pinned,
            folders
                .pinned
                .iter()
                .map(|path| Folder::at(expanded(path, home)))
                .collect(),
        ),
        group(
            Source::Patterns,
            folders
                .patterns
                .iter()
                .flat_map(|pattern| matching(pattern, home))
                .map(Folder::at)
                .collect(),
        ),
    ];
    let commands: Vec<Group> = std::thread::scope(|scope| {
        let running: Vec<_> = folders
            .commands
            .iter()
            .map(|command| (command, scope.spawn(move || run(command, home, time))))
            .collect();
        running
            .into_iter()
            .map(|(command, running)| {
                let source = Source::Command {
                    name: command.name.clone(),
                };
                match running
                    .join()
                    .unwrap_or_else(|_| Err("the command could not be read".into()))
                {
                    Ok(folders) => group(source, folders),
                    Err(failure) => Group {
                        source,
                        folders: Vec::new(),
                        failure: Some(failure),
                    },
                }
            })
            .collect()
    });
    groups.extend(commands);
    distinct(groups)
}

/// `groups` with the folders that are not there taken out, and each folder
/// left only in the first group that offers it.
pub fn distinct(groups: Vec<Group>) -> Vec<Group> {
    let mut seen = std::collections::HashSet::new();
    groups
        .into_iter()
        .map(|mut group| {
            group.folders.retain(|folder| {
                folder
                    .path
                    .canonicalize()
                    .is_ok_and(|real| real.is_dir() && seen.insert(real))
            });
            group
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn dirs(root: &Path, names: &[&str]) {
        for name in names {
            std::fs::create_dir_all(root.join(name)).unwrap();
        }
    }

    fn paths(group: &Group) -> Vec<&Path> {
        group.folders.iter().map(|f| f.path.as_path()).collect()
    }

    #[test]
    fn a_pattern_matches_folders_part_by_part() {
        let root = tempfile::tempdir().unwrap();
        dirs(
            root.path(),
            &[
                "ghq/github.com/a/x",
                "ghq/github.com/b/y",
                "ghq/gitlab.com/c/z",
                "ghq/github.com/a/.hidden",
            ],
        );
        std::fs::write(root.path().join("ghq/github.com/a/file"), "").unwrap();
        let found = matching("~/ghq/*/*/*", Some(root.path()));
        let found: Vec<_> = found
            .iter()
            .map(|p| p.strip_prefix(root.path()).unwrap())
            .collect();
        assert_eq!(
            found,
            [
                Path::new("ghq/github.com/a/x"),
                Path::new("ghq/github.com/b/y"),
                Path::new("ghq/gitlab.com/c/z")
            ]
        );
        let one = matching("~/ghq/github.co?/b/*", Some(root.path()));
        assert_eq!(one, [root.path().join("ghq/github.com/b/y")]);
        assert_eq!(
            matching("~/ghq/*/a/.*", Some(root.path())),
            [root.path().join("ghq/github.com/a/.hidden")]
        );
    }

    #[test]
    fn a_command_prints_paths_or_objects_one_per_line() {
        let home = Path::new("/home/me");
        let output = "/work/a\n~/b\n\n{\"path\":\"/work/c\",\"name\":\"C\",\"description\":\"see\"}\nrelative\n{\"name\":\"no path\"}\n";
        assert_eq!(
            printed(output, Some(home)),
            [
                Folder {
                    path: "/work/a".into(),
                    name: "a".into(),
                    description: None
                },
                Folder {
                    path: "/home/me/b".into(),
                    name: "b".into(),
                    description: None
                },
                Folder {
                    path: "/work/c".into(),
                    name: "C".into(),
                    description: Some("see".into())
                },
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_command_runs_in_the_home_folder() {
        let home = tempfile::tempdir().unwrap();
        let command = Command {
            name: "here".into(),
            run: vec!["pwd".into()],
        };
        let folders = run(&command, Some(home.path()), COMMAND_TIME).unwrap();
        assert_eq!(
            folders[0].path.canonicalize().unwrap(),
            home.path().canonicalize().unwrap()
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_command_that_fails_says_the_last_line_of_its_errors() {
        let command = Command {
            name: "bad".into(),
            run: vec![
                "sh".into(),
                "-c".into(),
                "echo /tmp; echo first >&2; echo last >&2; exit 3".into(),
            ],
        };
        assert_eq!(run(&command, None, COMMAND_TIME).unwrap_err(), "last");
        let missing = Command {
            name: "none".into(),
            run: vec!["/no/such/program".into()],
        };
        assert!(run(&missing, None, COMMAND_TIME).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_command_that_takes_too_long_fails() {
        let command = Command {
            name: "slow".into(),
            run: vec!["sleep".into(), "5".into()],
        };
        let started = std::time::Instant::now();
        assert!(run(&command, None, Duration::from_millis(100)).is_err());
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[cfg(unix)]
    #[test]
    fn a_command_that_takes_too_long_says_the_last_line_of_its_errors() {
        let command = Command {
            name: "slow".into(),
            run: vec![
                "sh".into(),
                "-c".into(),
                "echo 'waiting for the network' >&2; sleep 5".into(),
            ],
        };
        let failure = run(&command, None, Duration::from_millis(300)).unwrap_err();
        assert!(failure.contains("waiting for the network"), "{failure}");
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_reached_through_a_link_is_offered_once() {
        let root = tempfile::tempdir().unwrap();
        dirs(root.path(), &["real"]);
        std::os::unix::fs::symlink(root.path().join("real"), root.path().join("link")).unwrap();
        let folder = |name: &str| Folder::at(root.path().join(name));
        let groups = distinct(vec![
            Group {
                source: Source::Pinned,
                folders: vec![folder("link")],
                failure: None,
            },
            Group {
                source: Source::Patterns,
                folders: vec![folder("real")],
                failure: None,
            },
        ]);
        assert_eq!(paths(&groups[0]), [root.path().join("link")]);
        assert_eq!(paths(&groups[1]), Vec::<PathBuf>::new());
    }

    #[cfg(unix)]
    #[test]
    fn a_program_a_command_that_printed_its_folders_left_running_ends() {
        let dir = tempfile::tempdir().unwrap();
        let pid = dir.path().join("pid");
        let command = Command {
            name: "left".into(),
            run: vec![
                "sh".into(),
                "-c".into(),
                format!(
                    "echo /tmp; sleep 30 >/dev/null & echo $! > '{}'",
                    pid.display()
                ),
            ],
        };
        assert_eq!(
            run(&command, None, Duration::from_secs(2)).unwrap().len(),
            1
        );
        let pid: i32 = std::fs::read_to_string(&pid)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        let ended = (0..100).any(|_| {
            // SAFETY: signal 0 only asks whether the process is there.
            let there = unsafe { libc::kill(pid, 0) } == 0;
            if there {
                std::thread::sleep(Duration::from_millis(10));
            }
            !there
        });
        assert!(ended, "the program the command left running still runs");
    }

    #[cfg(unix)]
    #[test]
    fn a_command_whose_output_a_program_it_left_running_holds_fails_in_time_and_that_program_ends()
    {
        let dir = tempfile::tempdir().unwrap();
        let pid = dir.path().join("pid");
        let command = Command {
            name: "left".into(),
            run: vec![
                "sh".into(),
                "-c".into(),
                format!("echo /tmp; sleep 30 & echo $! > '{}'", pid.display()),
            ],
        };
        let started = std::time::Instant::now();
        assert!(run(&command, None, Duration::from_millis(300)).is_err());
        assert!(started.elapsed() < Duration::from_secs(2));
        let pid: i32 = std::fs::read_to_string(&pid)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        let ended = (0..100).any(|_| {
            // SAFETY: signal 0 only asks whether the process is there.
            let there = unsafe { libc::kill(pid, 0) } == 0;
            if there {
                std::thread::sleep(Duration::from_millis(10));
            }
            !there
        });
        assert!(ended, "the program the command left running still runs");
    }

    #[test]
    fn a_folder_is_offered_once_in_the_first_group_and_only_when_it_is_there() {
        let root = tempfile::tempdir().unwrap();
        dirs(root.path(), &["a", "b"]);
        let folder = |name: &str| Folder {
            path: root.path().join(name),
            name: name.into(),
            description: None,
        };
        let groups = distinct(vec![
            Group {
                source: Source::Recent,
                folders: vec![folder("a"), folder("gone")],
                failure: None,
            },
            Group {
                source: Source::Pinned,
                folders: vec![folder("a"), folder("b")],
                failure: None,
            },
        ]);
        assert_eq!(paths(&groups[0]), [root.path().join("a")]);
        assert_eq!(paths(&groups[1]), [root.path().join("b")]);
    }

    #[cfg(unix)]
    #[test]
    fn the_sources_are_offered_as_groups_recent_first() {
        let root = tempfile::tempdir().unwrap();
        dirs(root.path(), &["r", "p", "src/x", "src/y"]);
        let sources = Folders {
            recent: None,
            pinned: vec!["~/p".into(), "~/r".into()],
            patterns: vec!["~/src/*".into()],
            commands: vec![
                Command {
                    name: "echo".into(),
                    run: vec!["echo".into(), "~/src/y".into()],
                },
                Command {
                    name: "broken".into(),
                    run: vec!["false".into()],
                },
            ],
        };
        let recent = [Recent::new(root.path().join("r"), "claude", 1)];
        let groups = offered(&sources, &recent, Some(root.path()), COMMAND_TIME);
        let sources: Vec<_> = groups.iter().map(|g| g.source.clone()).collect();
        assert_eq!(
            sources,
            [
                Source::Recent,
                Source::Pinned,
                Source::Patterns,
                Source::Command {
                    name: "echo".into()
                },
                Source::Command {
                    name: "broken".into()
                },
            ]
        );
        assert_eq!(paths(&groups[0]), [root.path().join("r")]);
        assert_eq!(paths(&groups[1]), [root.path().join("p")]);
        assert_eq!(
            paths(&groups[2]),
            [root.path().join("src/x"), root.path().join("src/y")]
        );
        assert_eq!(paths(&groups[3]), Vec::<PathBuf>::new());
        assert!(groups[4].failure.is_some());
    }
}
