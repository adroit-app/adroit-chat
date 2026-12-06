# Let the host withdraw an ask through a signal it passes with it

Status: Accepted

## Context

An ask stayed open in the Chat until the user answered it. The agent can
stop waiting before that: it cancels the request with `$/cancel_request`,
and a host that shows one session to several clients, as Adroit does on
each device, sees one client answer for all. The other clients kept open
an ask nothing waited on, and an answer given there went nowhere.

## Decision

The host passes an `AbortSignal` with each ask and aborts it once the agent
no longer waits on the ask. The Chat then closes the ask without the user's
answer, keeps it in the transcript as no longer asked, and answers the host
as ACP has a client answer a cancelled request.

## Alternatives considered

- A method on the client that names the ask to close. The Chat would have
  to give the host an id for each ask, while the host already holds a
  signal: the ACP SDK aborts one for every request the agent cancels.
- Let the host answer the ask as cancelled. The user would see an answer
  they did not give.
- Reject the host's promise with the signal's reason. The SDK sends a
  rejection as an error, while ACP has the client answer a cancelled
  request with the `cancelled` outcome.

## Consequences

- A host that forwards ACP passes its request's signal through and sends
  the answer back as it does any other.
- A host that relays a session to several clients aborts the signal when
  another client's answer arrives, and drops the Chat's answer.
- A host that passes no signal sees asks behave as before.
