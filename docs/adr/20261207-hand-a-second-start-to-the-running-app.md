# Hand a second start to the running app

Status: Accepted

## Context

Started from a terminal while it already ran, the program started a
second app: another menu bar and Dock icon, with windows of its own. A
session held by a window of the first app was unknown to the second, so
holding each session in one window could not be kept across them.

## Decision

The app runs once per user. Started again, the program parses its command
line itself, so a mistake or `--help` is still answered in the terminal,
then hands the arguments and its current folder to the running app and
exits. The running app opens what they ask for as a first start would, or
brings forward the window that already holds the session.

## Alternatives considered

- Keep separate apps and share which sessions are held through a file.
  Every app would have to clear what a crashed one left, and each would
  still have its own menu bar and Dock icon.
- Refuse to start while another app runs. Starting a session from a
  terminal is the way the command line is meant to be used.

## Consequences

- A second start returns at once; the terminal does not wait for its
  window.
- The agent of a window opened that way runs with the running app's
  environment, not the terminal's.
- On Linux the app reaches the running one over D-Bus.
