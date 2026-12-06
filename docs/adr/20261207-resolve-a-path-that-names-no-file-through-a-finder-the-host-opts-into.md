# Resolve a path that names no file through a finder the host opts into

Status: Accepted

## Context

Agents name files by their bare name (`controller.ts:42`) or by a path
relative to some folder other than the session's, and often work in a
copy of the repository below the session's folder, such as a worktree.
Resolved against the session's folder, such a path names no file, or the
wrong copy of it. The Chat holds the files the session's tool calls
touched but cannot look at the disk; the host can, but does not know what
the agent touched. Hosts that open files themselves, such as Adroit, rely
on `open-location` as it is
(`20261206-leave-opening-files-and-links-to-the-host.md`).

## Decision

A host that can look in the session's folder gives the Chat a file
finder. With one, a relative path the user clicks is resolved before it
goes to the host: to the files the session's tool calls touched that end
with it, most recent first; failing those, to the path under the agent's
own working folder or the session's, when it exists there; failing that,
to the files under the session's folder that end with it, as the finder
searches. One file is opened, several are offered in a menu, and none is
said. Without a finder, a click goes to the host as before.

## Alternatives considered

- Offer the touched files in `open-location` and leave the rest to the
  host. Each host would rebuild the menu and the search, and the window
  would still need both.
- Search the folder and choose in the host alone. The host does not know
  which files the agent touched, so a worktree's copy loses to the copy at
  the session's folder.
- Resolve every relative path, finder or not. The Chat cannot search the
  disk, and a host that opens paths itself would get paths it did not ask
  for.

## Consequences

- The desktop window resolves through the plugin; a host without a finder
  sees `open-location` exactly as before.
- A relative path the agent touched in another copy opens that copy, even
  when the session's folder holds a file at the same path.
- The folder search is bounded, so a file deep in a large folder may not be
  found.
