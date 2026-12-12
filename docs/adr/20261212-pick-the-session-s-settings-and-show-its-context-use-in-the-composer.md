# Pick the session's settings and show its context use in the composer

Status: Accepted. Supersedes in part
20261212-leave-the-session-s-header-to-the-host.md.

## Context

With the session's header left to the host, changing the mode, the model
or the effort became the host's to offer, and a host that offers nothing
leaves the user no way to change them. These settings, and how full the
context window is, bear on the prompt the user is writing: they decide how
the agent takes it and how much room it has, and are looked at and changed
just before sending. The rest of what the header showed, the session's
name, the agent, how its work stands, the account and its cost, describes
the session rather than the next prompt.

## Decision

The Chat's own composer picks the session's mode, model and effort, where
the agent offers them as config options, and shows how full the context
window is. Everything else that describes the session stays the host's to
draw.

## Alternatives considered

- Leave the settings to the host, as the header was. Every host would draw
  the same picks beside the composer it does not own, and one that draws
  none leaves the settings unchangeable.
- Bring the whole header back into the Chat. It would repeat, in the wrong
  place, what a host such as Adroit shows in its own tabs and panes.

## Consequences

- A host that keeps its own setting controls shows them twice; one that
  wants only its own hides the composer's by putting its own input in the
  composer's place, which takes the picks with it.
- A refused change to a setting is said in the composer again.
