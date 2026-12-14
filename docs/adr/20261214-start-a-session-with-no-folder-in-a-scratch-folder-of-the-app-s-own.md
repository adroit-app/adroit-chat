# Start a session with no folder in a scratch folder of the app's own

Status: Accepted

## Context

Every session ran in a folder, and the start form asked for one before it
started anything. Started from the Dock or Finder, the app had no folder
to offer but the home folder, where an agent's files mix with the user's.
Much of what a chat window is opened for, a question or a sketch, belongs
to no project.

## Decision

A session with no folder chosen starts in the scratch folder: one folder
of the app's own, shared by every such session, made the first time a
session starts there and readable by the user alone. Started from the
Dock or Finder, the app starts in it, an agent named or not; started from
a terminal with no folder named, it starts in the current one. The
settings may name another folder for it.

## Alternatives considered

- A new folder for each session. The folders pile up with nothing to say
  when one can go, and a session continued later must find its own again.
- The home folder. An agent writing there writes among the user's own
  files.
- The temporary folder. The system clears it, and the agent's sessions in
  it, without asking.

## Consequences

- The start screen can start a session from a prompt alone.
- Sessions in the scratch folder share it: what one writes, the next sees.
- The scratch folder is not among the folders used lately, which list the
  folders the user chose.
