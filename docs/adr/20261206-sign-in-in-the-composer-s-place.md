# Sign in in the composer's place

Status: Accepted

## Context

An agent may need the user to sign in before a session opens, or may lose
the sign-in between turns. ACP reports both as `auth_required` and lists
the agent's ways to sign in; some the agent handles itself, others run in
a terminal the client opens. A Chat that only showed the error would leave
the user to find a terminal and the right command, and to write the failed
prompt again.

## Decision

Sign-in is part of the Chat: while the agent waits for it, its ways to sign
in take the composer's place, as asks do. The Chat signs in through the
connection for ways the agent handles and asks the host to run terminal
ways. A turn that failed for want of sign-in is recorded so, and its prompt
is offered again, under its own idempotency key, once the user has signed
in.

## Alternatives considered

- Leave sign-in to the host, outside the Chat. Every host would rebuild the
  same flow, and the failed prompt would be the host's to keep.
- Run terminal ways inside the Chat. A web component cannot open a
  terminal; only the host can.

## Consequences

- A host that runs agents with terminal sign-in implements one callback.
- The same prompt is not run twice: the agent tells a resend by its key.
