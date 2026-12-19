# Show what fills the context window as the Chat's own view

Status: Accepted

## Context

The composer shows how full the context window is, not what fills it. Claude
Code's `/context` shows that in a terminal, and is of no use through the
Chat. acp-adapter answers the same question as data, for the agents that can
tell.

## Decision

The Chat draws what fills the context window itself, from the parts the
connection tells, read when the user asks to see it. The user asks from the
ring in the composer or with `/context`, which the Chat runs and never sends
to the agent. A connection that cannot tell the parts has neither.

## Alternatives considered

- Send `/context` to the agent and draw its reply. The reply enters the
  conversation, using up the window it measures, waits for the turn that
  runs, and is written for a terminal.
- Leave the view to the host, as the session's header is. How full the
  window is already sits in the composer because it bears on the next
  prompt, and so does what to clear from it.
- Show the parts in the transcript. They are of one moment, and an old
  reading left in the conversation looks current.

## Consequences

- `/context` is the Chat's where the connection can tell, over an agent's
  command of the same name; a host's command of that name still stands over
  it.
- What is shown is as old as its last reading; opening the view reads again.
