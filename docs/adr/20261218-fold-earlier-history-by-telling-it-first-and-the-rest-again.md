# Fold earlier history by telling it first and the rest again

Status: Accepted

## Context

A host may tell the Chat only the latest part of a session and give the
earlier history only as the user reads back to it. What was told may
continue what the earlier history began, such as a message chunked across
the boundary or a tool call started before it and finished after. The
Chat's state is a fold of what it was told, in order, and the same updates
folded in another order make another transcript.

## Decision

While earlier history may still come, the controller keeps what it was
told. When a run of earlier history arrives, the state is folded anew from
the earlier runs, the oldest first, followed by everything kept, without
changing the id of any row already shown.

## Alternatives considered

- Prepend to the state: put the earlier run's entries before the first, and
  merge what continues across the boundary. Each kind of update would need a
  second, backward fold, kept in step with the forward one.
- Have the host send the whole session again with the earlier part in front.
  It costs the host the replay that telling only the latest part set out to
  avoid.

## Consequences

- Earlier history folds exactly as it would had it been told first.
- While earlier history may come, the controller holds every event it was
  told, and each run folds them all again. A connection that tells no earlier
  history keeps nothing.
