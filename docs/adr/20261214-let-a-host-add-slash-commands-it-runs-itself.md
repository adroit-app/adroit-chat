# Let a host add slash commands it runs itself

Status: Accepted

## Context

Some things a user asks for from the composer are the host's to do, not
the agent's: continuing another of the agent's sessions in the window, for
one. Claude Code offers that as `/resume` in its terminal, and users type
it in the Chat the same way. The composer's `/` offers only the agent's
commands, and everything sent goes to the agent, which knows nothing of
the window.

## Decision

A host gives `<adroit-chat>` slash commands of its own. `/` offers them
with the agent's, and a prompt that is one of them is handed to the host
as an event instead of being sent to the agent.

## Alternatives considered

- A completion provider of the host's for `/`. It can list the commands,
  but what it completes is still sent to the agent as a prompt.
- A menu or a key of the host's outside the composer. The user would have
  to learn a second way to ask for what they already type as a command.

## Consequences

- A host's command hides an agent's of the same name, which the user can no
  longer send from the composer.
- What a host command does, and whether it says anything in the
  transcript, is the host's.
