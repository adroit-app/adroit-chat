# Leave opening files and links to the host

Status: Accepted

## Context

The Chat shows many paths: in tool calls, diffs, the user's `@` mentions,
links and code in replies. In the desktop window a file opens in the
user's editor; in Adroit the file is on another machine and opens in
Adroit's own viewer. A webview that followed a link would leave the Chat.

## Decision

The Chat never opens a file or follows a link. It tells the host what was
clicked, as a location (path as written, resolved against the session's
folder, line and column) or a URL, through an event or a callback, and
draws paths as links only when a host says it opens them.

## Alternatives considered

- Open files from the Chat with the platform's means. A web component has
  none, and in Adroit the files are not where the Chat runs.
- Let links navigate. The Chat's page would be replaced by what was
  clicked.

## Consequences

- Each host decides what opening means: the desktop window opens files
  with the system, Adroit in its viewer.
- Without a host that opens files, paths are plain text and clicks do
  nothing.
