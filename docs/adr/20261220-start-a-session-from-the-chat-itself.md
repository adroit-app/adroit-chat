# Start a session from the Chat itself

Status: Accepted. Supersedes in part
20261214-lead-the-start-screen-with-the-prompt-and-resume-through-a-picker.md.

## Context

The start screen had a prompt field of its own beside the Chat's composer.
Each thing the composer gained, such as its keys, completion, Neovim and the
picks of mode, model and effort, was missing there or had to be built twice,
and the first prompt was written in an input unlike every later one. An agent
told its settings only once a session was open; acp-adapter now tells those
a session would start with beforehand.

## Decision

The start screen is the Chat before its session. The first prompt is written
in the Chat's composer, with the settings the agent would start with to pick
from, over a connection whose first prompt starts the session. What the
session starts from, with the chosen agent's sessions to continue among it,
is a form in the place of the empty conversation.

## Alternatives considered

- Give the start screen's own prompt field what the composer has. Every
  change to the composer would have to be made in both, as it had not been.
- Open a session as the screen opens and choose within it. A change of the
  folder or the agent would leave a session behind that nobody wrote in.

## Consequences

- What the composer gains, the start screen has.
- The chosen agent is started to tell its settings and asked for its
  sessions each time the agent or the folder changes.
- An agent that does not tell its settings before a session offers none to
  pick until its session opens.
- A session can be continued with a prompt.
