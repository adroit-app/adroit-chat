# Say what the agent is doing from what it tells, apart from the transcript

Status: Accepted

## Context

An agent can think without saying so, or write a tool's long input, for more
than a minute before anything of it reaches the session: ACP has no update
for either, and a tool call is reported only once its input is whole. The
conversation then stands still, and the user cannot tell work from a hang.

## Decision

The connection tells what the agent is doing now as a value of its own,
beside the session's updates, each telling in place of the last. The Chat
shows it at the end of the conversation and never makes it part of the
transcript. An agent that tells nothing is shown only as working.

## Alternatives considered

- Report the tool call as soon as its input begins. A call that is never made
  would stay in the transcript, and hosts take a call's title and input as
  what the agent asked to do, which is not yet known.
- Tell it as an empty thought or a message. It would be history: replayed,
  copied and counted as the agent's answer.
- Guess it from what came last. Silence after a reply looks the same whether
  the agent thinks, writes a file or waits for its model.

## Consequences

- What an agent does not tell cannot be named; every agent is still seen to
  work.
- A replayed session shows nothing of it.
- What is told has to end with its turn, since nothing later in the
  transcript settles it.
- When ACP tells a tool's input as it is written, the Chat moves to it.
