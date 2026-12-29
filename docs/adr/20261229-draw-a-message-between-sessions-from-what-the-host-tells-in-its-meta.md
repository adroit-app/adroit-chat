# Draw a message between sessions from what the host tells in its _meta

Status: Accepted

## Context

A host can let its sessions write to each other. ACP has no way for one
session's words to reach another's agent but a prompt, and an agent sends
them with a tool call. The Chat therefore drew what another session said as
the user's own prompt, with the heading the host wrote for the agent, and
what the agent sent as a call named after the host's tool. Exchanges between
agents outshouted what the user and the agent said.

## Decision

A host tells that a prompt or a tool call is a message between sessions, and
what was said without what it wrote around it, in the update's `_meta` under
the Chat's own key. The Chat draws such a message as a row like a tool
call's, whichever way it went. A message received is not the user's prompt
anywhere in the Chat, though it begins a turn as one does. Only the user's
own words, passed on by another session, stay their prompt.

## Alternatives considered

- Recognize the heading in the prompt's text. It is written for the agent and
  changes with the host, and a user can quote it.
- Take ACP's `session_message`. It tells of messages between an agent's own
  sessions and does not prompt one, so the host's prompt would still be
  reported beside it.
- Leave these messages out of the transcript. The agent answers them, and an
  answer to nothing cannot be followed.
- Let the host draw the row. Every host would rebuild the tool row, and the
  Chat would still have to know which prompts are not the user's.

## Consequences

- Any host can have its sessions' messages drawn so, with no new method.
- Whatever the Chat makes of the user's prompts has to ask whether a prompt
  is the user's.
- When ACP defines who a prompt comes from, the Chat moves to it.
