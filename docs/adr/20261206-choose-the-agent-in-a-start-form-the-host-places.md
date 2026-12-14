# Choose the agent in a start form the host places

Status: Accepted. Superseded in part by
20261214-lead-the-start-screen-with-the-prompt-and-resume-through-a-picker.md.

## Context

Started without an agent, as from Finder or a new window, the app could
only say how to start it from a terminal. Which agents can run and in which
folder is known to the host, not to the Chat, and the Chat shows a session
that already exists.

## Decision

A start form, a web component of its own beside `<adroit-chat>`, lets the
user choose an agent, a folder and a session to resume. The host gives it
the agents it can start and the defaults, and starts the session it is
asked for. The app shows the form in a window that has no session yet; an
agent named on the command line starts at once, and the other arguments
become the form's defaults for later windows.

## Alternatives considered

- Put the form in `<adroit-chat>`'s empty transcript. The Chat would show
  something before any session exists and would have to know which agents
  a host can start.
- Make the command line only set the form's defaults. Naming an agent in a
  terminal already says what to start; asking again adds a step.
- Choose model and permission mode in the form. ACP lets a session change
  them once it runs, which the Chat already offers.

## Consequences

- A host may use the form or its own way to start sessions.
- The app no longer needs a window that only says how to start it.
