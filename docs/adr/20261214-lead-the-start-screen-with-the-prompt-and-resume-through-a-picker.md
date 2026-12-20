# Lead the start screen with the prompt and resume through a picker

Status: Accepted. Supersedes in part
20261206-choose-the-agent-in-a-start-form-the-host-places.md. Superseded in
part by 20261220-start-a-session-from-the-chat-itself.md.

## Context

The start form listed, beside the folders, the sessions every agent had in
the chosen folder, asking every agent each time a folder was chosen. Most
windows start a new session, and the form took a folder, an agent and a
press of Start before the first prompt could be written.

## Decision

The start screen leads with the first prompt, under the agent and the
folder; sending it starts the session. The sessions to continue are listed
only when the user asks, from the start screen, from a session's window or
from the command line, and they are the chosen agent's sessions in the
chosen folder.

## Alternatives considered

- Keep the sessions beside the form. Listing them as the form opens asks
  every agent each time, and the list pushes the prompt aside.
- List every agent's sessions in the picker. A session is continued by the
  agent that has it; choosing the agent first keeps the list short.
- Choose the model and the mode on the start screen. An agent says which
  it offers only once a session is open, and the Chat already lets the
  session change them.

## Consequences

- A session can start from a prompt alone.
- An agent is asked for its sessions only when the user asks to continue
  one.
- Continuing a session from a session's window replaces the session the
  window shows.
