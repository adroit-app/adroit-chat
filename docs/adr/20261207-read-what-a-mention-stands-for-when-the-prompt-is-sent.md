# Read what a mention stands for when the prompt is sent

Status: Accepted

## Context

A mention taken from a completion was sent as a `resource_link` beside the
text (20261206-complete-through-providers-the-host-supplies.md). Adroit's
mentions name its sessions and terminals by `adroit://` URIs, which an agent
such as Claude Code cannot read: the content has to go in the prompt, as an
embedded ACP `resource`. Only the host can read it.

## Decision

A provider may resolve an item it listed into the blocks it stands for. The
Chat resolves every accepted item still written in the text when the prompt
is sent, and sends what the provider returns in place of the
`resource_link`. A resolve that fails, runs past a bound in time, or brings
more than a bound in size keeps the prompt unsent, with the text kept and
the reason shown. Stopping, closing the session or removing the Chat aborts
the resolves running.

## Alternatives considered

- Resolve when the item is accepted. Listing or accepting would read every
  session or terminal mentioned, and the prompt would carry them as they
  were then, not as they are when it goes.
- Carry the content on the completion item. A list would read everything it
  offers.
- Send the `resource_link` when a resolve fails. The agent would get a link
  it cannot follow, and the user would not learn that the content was left
  out.
- Leave resolving to the host, through a hook on sending. Every host would
  rebuild the matching of accepted items to the text, the bounds and the
  aborting.

## Consequences

- A prompt with a mention to resolve goes after a wait, which the user can
  stop.
- A provider without a resolver sends a `resource_link`, as before.
- The bounds belong to the Chat, not to each provider.
