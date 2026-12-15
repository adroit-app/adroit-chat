# Draw only the end of the conversation, and earlier rows as they are scrolled to

Status: Accepted

## Context

`<adroit-chat>` drew every row of the conversation on every update. While a
turn streams it updates once a chunk, so the longer the conversation, the
more each chunk cost, and a long session opened at once cost as much again
before anything showed. Most of that cost is the rows above the view: the
earlier part of a conversation is read only when the user scrolls back to it.

## Decision

The Chat draws the rows at the end of the conversation, and draws earlier
ones only as the view is scrolled up to them. Once the view follows the end
again, the rows drawn for reading back are let go.

## Alternatives considered

- Draw every row, and skip the work for rows that did not change. An update
  costs less, but opening a long conversation still draws all of it, and
  the document keeps every row.
- Leave the rows out of view to the browser (`content-visibility`). It
  saves laying them out and painting them, not building them, which is
  where the time goes.

## Consequences

- An update costs what the rows drawn cost, however long the conversation.
- Text in rows not drawn is not in the page, so the page's own find does not
  reach it until the view is scrolled back to it.
- Rows drawn above the view must not move what is read; the Chat keeps the
  view in place as they come in, which the browser does not do for it in
  every engine.
