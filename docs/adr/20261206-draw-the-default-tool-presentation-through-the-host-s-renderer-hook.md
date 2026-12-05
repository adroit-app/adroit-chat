# Draw the default tool presentation through the host's renderer hook

Status: Accepted

## Context

A tool call's input was drawn as JSON unless the host chose otherwise, so
an edit read as a dump of `old_string` and `new_string`, and a read or a
search as an object of a few short values. Well-known tools need a
readable default. A host that wants to change one of them, or draw its own
tools beside them, must be able to do anything the default does; a default
drawn by a private path would hold features and speed a host cannot reach.

## Decision

The Chat's own presentation of tool calls is a tool renderer, exported as
`defaultToolRenderer` and built from per-kind renderers, that goes through
the same hook, types and code a host's renderer does. A host's renderer is
composed with it: what the host leaves out, the default draws. What the
default needs that the renderings could not express is added to the public
renderings, never drawn around them.

## Alternatives considered

- Draw known tools inside the Chat and keep the renderer hook for the rest.
  A host could not draw a known tool its own way while keeping the others,
  nor build what the default builds.
- Leave readable presentations to each host. Every host would rewrite the
  same presentations for the same agents.

## Consequences

- The Chat with no renderer set draws exactly as with `defaultToolRenderer`
  set.
- A host can take the default apart, replace a kind, or wrap it.
- The renderings are public surface: labelled fields, groups, text of a
  rendering's own and drawing nothing are part of it.
