# Leave the session's header to the host

Status: Accepted. Superseded in part by
20261212-pick-the-session-s-settings-and-show-its-context-use-in-the-composer.md.

## Context

`<adroit-chat>` drew a header over the transcript: the session's name, the
agent with its model, effort and mode, how its work stood, the account,
and what the session had used. The element's shadow DOM left a host no way
to move, restyle or drop it. Adroit shows several sessions at once and
wants their names and settings in its own tabs and detail pane, so the
Chat's header repeated, in the wrong place, what Adroit already showed.

## Decision

`<adroit-chat>` draws the conversation and nothing about the session
around it. What names and describes the session (its title, the agent and
its settings, how its work stands, the account, usage and cost) is the
host's to draw. chat-core gives a host what it needs to draw them: the
state through the Chat's controller, and the functions that read it the
way the Chat used to. The Chat keeps the session's title and renaming, as
the agent's, for any host to show.

## Alternatives considered

- Keep the header and let a host hide it, by an attribute or a part.
  Every host that wants the information elsewhere would hide the header
  and draw its own anyway, and the Chat would carry a second presentation
  of the same state to keep consistent.
- Keep the header and expose its pieces through CSS parts and slots. A
  host could restyle it but not move it out of the Chat, which is what
  Adroit needs.

## Consequences

- The adroit-chat window draws its own header over the Chat.
- Changing a setting, and why a change was refused, become the host's to
  offer.
- A host that drew nothing before shows nothing of the session now; this
  is a breaking change for hosts of `<adroit-chat>`.
