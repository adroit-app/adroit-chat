# Read a tool call's progress from its _meta

Status: Accepted

## Context

A script an agent starts can go through hundreds of items for minutes, often
after the turn that started it has ended. A host can follow the script and
knows how far it is, but ACP has no field that says how much of a tool call
is done: a call has a status and content, a plan has steps the agent writes,
and background work is the agent's own list, without counts.

## Decision

A host tells progress as an ordinary ACP tool call of its own, and how far it
is in that call's `_meta` under the Chat's own key. The Chat reads it there
and draws the call by it. Such a call is told beside the agent's work: it
never counts as something the agent said or did.

## Alternatives considered

- Add an update kind of our own. An ACP client that does not know it shows
  nothing, while a tool call is at least a row with a title and a status, and
  a stored session replays it without a rule of its own.
- Read counts out of the call's text content. What a script prints is no
  format, and a count guessed from it can be wrong.
- Tell it as background work. That list is the agent's, replaced whole at
  each of its reports, and leaves nothing in the conversation once work ends.

## Consequences

- Any host can show progress by sending tool calls, with no new method.
- The Chat has to keep these calls out of what it concludes from the agent's
  own calls, such as that the agent has answered a prompt.
- When ACP defines progress for a tool call, the Chat moves to it.
