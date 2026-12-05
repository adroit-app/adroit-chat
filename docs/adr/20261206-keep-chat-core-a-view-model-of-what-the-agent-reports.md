# Keep chat-core a view model of what the agent reports

Status: Accepted

## Context

A session's prompts, held prompts, pending permissions and idempotency keys
belong to the agent side, which persists them and replays them when a
session is resumed. A client that kept its own copy would disagree with it
after a reconnect, a resume, or another client acting on the same session.

## Decision

`chat-core` is a pure fold of what the connection delivered — updates,
responses to the Chat's requests, and the agent's requests — into what the
Chat draws. It decides nothing the agent owns: prompts are sent as written,
held prompts and open asks are shown as the agent reported them, and the
whole state can be rebuilt from a replay of the session.

## Alternatives considered

- A client-side queue that holds prompts until the agent is idle. It would
  be lost on reload and could not be seen by another client. The one
  exception is the v1 adapter, which stands in for an agent side that cannot
  hold prompts at all.

## Consequences

- Reopening a session, or opening it in a second window, shows the same
  state.
- What the Chat can offer for held prompts depends on what the agent side
  can do with them.
