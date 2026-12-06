# Offer a copy of a session that may still run elsewhere

Status: Accepted

## Context

A conversation started in a terminal, with `claude` or `codex`, can be
continued in the app while the terminal still runs it. Two processes then
write one transcript, and the conversation no longer loads as either saw
it. Holding each session in one window
(20261207-hold-each-session-in-one-window.md) covers the app's own windows
only. Nothing public tells whether a terminal still runs a conversation; the
only sign the agents give is when its history last changed. ACP's
`session/fork` continues a copy of a session under a new id and leaves the
session itself untouched, for the agents that fork.

## Decision

A session to continue whose history changed in the last few minutes is
taken to be possibly running elsewhere. Continuing one, from the start
form or the command line, needs the user's word: the app warns, and offers
to continue a copy of it, by default, or to continue the session itself
once the user knows it has stopped there. The copy is offered only when
the agent advertises that it forks; otherwise the app only warns.

## Alternatives considered

- Detect the other process: look for a running `claude` or `codex` with the
  session's id. Neither agent promises how it runs or what it names, and a
  conversation may run on another machine sharing the folder.
- Always continue a copy. A session the user stopped in the terminal a
  moment ago is meant to go on as itself, and every resume would leave a
  copy behind.
- Only warn. The warning would leave the user nowhere safe to go when the
  terminal cannot be reached.

## Consequences

- A session the user stopped just before is still taken as running; the
  user continues it with one more choice.
- A session that rested longer than the window but still runs elsewhere is
  not caught.
- A copy is a session of its own: it is held by its new id, and the session
  it was made from stays free to continue.
