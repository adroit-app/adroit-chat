# Build the Chat's model on ACP v2, and reach v1 agents through an adapter

Status: Accepted

## Context

ACP v2 changes how a session is told: entities are created and updated by
id, foreground work is reported by state updates instead of lasting as long
as a prompt's request, and prompts sent during work are held by the agent.
The official TypeScript SDK carries the v2 schema. The agents the Chat
drives first, through acp-adapter, speak v1, with extensions that give v1
clients what v2 makes part of the protocol.

## Decision

The Chat's model and its connection interface follow ACP v2. An agent that
speaks v1 is reached through an adapter in `chat-core` that tells its
session in v2's terms, and uses acp-adapter's extensions when the agent side
offers them.

## Alternatives considered

- Build the model on v1, and add v2 later. The model would be shaped by the
  request that lasts a turn, which v2 removes; moving would rewrite it.
- Support both protocols throughout the model. Every rule would exist twice.

## Consequences

- Moving a host from v1 to v2 removes the adapter and changes nothing else.
- Agents without acp-adapter's extensions work, with fewer controls: their
  prompts sent during a turn wait in the adapter until it ends.
