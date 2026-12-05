# Answer asks in the composer's place

Status: Accepted

## Context

Permission requests and forms were drawn as cards in the transcript, where
they scrolled away from the user's eyes and hands: the composer stayed at
the bottom, ready for a prompt the agent could not take until the ask was
answered. Several subagents can ask at once, and a host may have put its
own input, an editor, in the composer's place.

## Decision

An ask the agent waits on is answered where prompts are written: while one
is open it takes the composer's place, the host's input included, and the
transcript keeps only a trace of it. The composer's draft is kept, and the
user can choose to write a message instead without answering.

## Alternatives considered

- Keep the asks in the transcript and scroll to them. The answer is still
  away from where the user types, and an ask further up is easily missed.
- A dialog over the window. It hides the transcript the user needs to judge
  the ask, and a host's input cannot be part of it.

## Consequences

- An open ask cannot be missed, and the keys that answer it are where the
  user's hands are.
- A host's input is hidden while an ask is shown; the Chat tells the host,
  so it can follow.
- The transcript no longer shows an open ask's details, only that a tool
  call waits.
