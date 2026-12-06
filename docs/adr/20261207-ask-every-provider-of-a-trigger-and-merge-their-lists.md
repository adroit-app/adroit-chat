# Ask every provider of a trigger and merge their lists

Status: Accepted

## Context

A host may hold several kinds of things a prompt can mention: Adroit has
sessions and terminals, and will have more. They share one trigger, `#`,
with a short prefix per kind (`#s:`, `#t:`), so that a new kind needs no new
key. The Chat asked only the first provider whose trigger matched, so a host
had to merge every kind into one provider that read the prefix itself.

## Decision

Several providers may share a trigger. The Chat asks every provider of the
typed trigger and merges their lists, grouped by kind. A provider may
declare the prefix it answers: a query that starts with that prefix and a
colon asks only the providers that declare it, and a bare trigger asks them
all, each item showing its kind.

## Alternatives considered

- Keep one provider per trigger and let the host merge its sources. Each
  host would rebuild the same merging and prefix reading, and adding a kind
  would mean changing the provider that holds the others.
- A trigger per kind. Every new kind would need a key of its own, and the
  keys left are often written in prompts as text.

## Consequences

- A host adds a kind by adding a provider.
- A trigger with one provider behaves as before.
