# Offer the suggested prompt as a draft the user takes, and never send it unasked

Status: Accepted

## Context

An agent such as Claude Code predicts the prompt the user sends next, and
ACP carries the prediction to the client. Claude Code's own terminal shows
it faintly in the empty input. The prediction is a guess about the user's
intent; a prompt sent from it acts in the user's working folder, and the
Chat cannot take a prompt back once the agent has it.

## Decision

The Chat shows the suggested prompt faintly in the empty draft, and a key
of the user's writes it as the draft. Only the user's send sends it; no key
or action sends the suggestion directly.

## Alternatives considered

- Send the suggestion with the send key on an empty draft. One key less, but
  a send key pressed by habit on an empty draft would run a guess the user
  never read.
- Offer the suggestion as a button or chip apart from the draft. It would
  take room in the composer for something that is shown only between turns,
  and would still have to decide whether it sends or fills the draft.

## Consequences

- Taking a suggestion costs a key more than sending it: the take, then the
  send.
- The user can change a suggestion before sending it, as any draft.
