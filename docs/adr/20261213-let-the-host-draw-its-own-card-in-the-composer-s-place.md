# Let the host draw its own card in the composer's place

Status: Accepted

## Context

A host can keep a session after its agent is gone: Adroit keeps sessions
that stopped and sessions whose host was lost. Such a session takes no
prompts, and the host has to say so where the user would type, and offer
to go on from there. The Chat cannot tell such a session from a live one,
and what going on means is the host's. A slot once let a host put its own
input in the composer's place; it went when the prompt's text came to be
taken through one input contract
(`20261212-fill-the-prompt-from-one-input-contract-the-built-in-input-and-neovim-share.md`),
and with it the only way to cover the composer.

## Decision

`<adroit-chat>` has a `composer` slot again, for content the host draws
instead of the composer: what the host puts there takes the composer's
place, and the Chat leaves the keys pressed in it to it. A prompt's text is
still written through the input contract, never through the slot.

## Alternatives considered

- A property that hides the composer, with the host's card drawn outside
  the Chat. The card would sit away from where the user looks, and the
  host would have to keep it in step with the held prompts, the asks and
  the plan the Chat lays out around the composer.
- A state the Chat learns from the connection, in which it draws a slot.
  The Chat would have to know what a session that takes no prompts is,
  which only the host knows.

## Consequences

- The host decides when its card shows, by putting it in and taking it
  out.
- What is in the slot draws itself: the Chat's styles and parts do not
  reach it.
