# Let a host put its own input in the composer's place

Status: Accepted

## Context

Adroit writes prompts in an embedded Neovim rather than a text box. The
Chat's composer sits under the prompts the agent holds, the asks it waits on
and the plan, and the Chat decides how those are laid out around it. A host
with its own input needs that input in the same place, and needs to know
what the composer knows: whether the agent works, whether a prompt can stop
it, which slash commands it offers. The Chat must not learn about Neovim.

## Decision

`<adroit-chat>` has a `composer` slot. An element the host puts there takes
the composer's place; with the slot empty the Chat shows its own composer.
The Chat exposes what an input needs as properties with a change event,
takes prompts through `send` with the same options its composer has, and
leaves the keys typed in the slotted element to that element.

## Alternatives considered

- Hide the composer and let the host place its input outside the Chat. The
  host would have to rebuild the layout of the held prompts, the asks and
  the plan around its input, and keep it in step with the Chat's.
- A Neovim-backed composer inside the Chat. It would tie the Chat to one
  editor and to a host that can run one.

## Consequences

- Any element can be the input, an editor in a webview or a plain field.
- The slotted input owns its keys, Escape included; a host that wants
  Escape to stop the agent says so to the Chat itself.
- The state an input needs is part of the Chat's public surface.
