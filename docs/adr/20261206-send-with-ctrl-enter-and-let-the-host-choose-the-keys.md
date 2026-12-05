# Send with Ctrl+Enter and let the host choose the keys

Status: Accepted

## Context

Prompts to a coding agent are often several lines long: steps, pasted
errors, code. With Enter sending, a prompt goes out half written the moment
the user reaches for a new line. People differ on this, and hosts differ:
a chat-like host may want Enter to send.

## Decision

In the Chat's composer Enter writes a new line and Ctrl+Enter sends (Cmd+Enter
as well on macOS); sending now, stopping the work, moves to Ctrl+Shift+Enter.
The keys for sending, a new line, sending now and stopping are a keymap the
host can set, with these as its defaults.

## Alternatives considered

- Keep Enter to send, as most chat windows do. A long prompt is the common
  case here, not the exception.
- Fixed keys with no keymap. A host whose users expect Enter to send could
  not give them that.

## Consequences

- A slip of Enter never sends a prompt by default.
- A host's own input can read the keymap and take the same keys.
