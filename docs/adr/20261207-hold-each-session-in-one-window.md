# Hold each session in one window

Status: Accepted

## Context

Each window runs an agent process of its own. Continuing a session that
another window already shows started a second process on it. Both then
append to the same history, the agent's transcript or thread, with turns
interleaved or written over, and the session no longer loads as either
window saw it.

## Decision

A session, an agent's session id, is held by one window of the app at
most. Asked to start or continue a session another window holds, from the
start form or the command line, the app starts nothing and brings that
window to the front. The start form marks the sessions other windows hold,
and picking one brings its window forward.

## Alternatives considered

- Let the agent refuse the second process. Not every agent locks its
  sessions, and the one that does not loses the history.
- Show the same session in a second window over one process. A window
  holds one session it binds and ends as it closes; sharing one would make
  the windows depend on each other.
- Warn and start it anyway. The user cannot repair a history that two
  processes wrote.

## Consequences

- The app knows which session each window holds, and forgets it as the
  window closes.
- A new session is known by its id only once the agent has opened it.
- The check spans one running app; a session continued from the agent's
  own command line is outside it.
