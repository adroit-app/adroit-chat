# Ask the host for each prompt's context as the prompt is sent

Status: Accepted

## Context

acp-adapter lets a prompt carry context: text the agent reads with it that
is never the user's message, such as a reminder to record a plan or the
state of the host's own views. What a host wants to say changes as the
session goes on, and a prompt reaches the Chat from several places: the
composer, the host's `send`, a reason given with a permission answer. A
prompt can also wait, be held by the agent, or be sent again after a
failure or a sign-in.

## Decision

The host gives the Chat a function that the Chat asks for a prompt's
context once, when the prompt is first sent, and only when the agent is
given context. The prompt keeps that context for every later attempt to
send it.

## Alternatives considered

- A fixed list the host sets on the element. It would be read whenever a
  prompt is sent, so the host would have to keep it current before every
  send it does not start itself, such as the composer's.
- Context passed only with the host's own `send`. The prompts the user
  writes in the composer, the usual ones, would carry none.
- Asking the host again on each attempt. A prompt sent again would carry
  context about a later state than the one it was written in, and a held
  prompt would differ from what the agent was first told.

## Consequences

- The host answers synchronously, from state it keeps at hand.
- A host whose agent is not given context is never asked.
