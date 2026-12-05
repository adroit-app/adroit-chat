# Speak ACP v2 to acp-adapter, and v1 only to agents that need it

Status: Accepted

## Context

The window reached acp-adapter over ACP v1 and turned it into the Chat's
v2 model with `fromV1`, which rebuilt what v2 says itself: when a prompt
was taken in, the session's state, a resent prompt's key. acp-adapter now
speaks v2 first, with its revision stated, behind an exactly pinned SDK.
Agents run with `--acp` may still speak only v1.

## Decision

The window's client asks for ACP v2 and hands the Chat the session as its
own `ChatConnection`. When an agent answers `initialize` with v1, the
client starts it again and speaks v1 to it, and the page reaches it
through `fromV1`. The SDK is pinned to the same exact version as
acp-adapter.

## Alternatives considered

- Stay on v1 with acp-adapter's extensions. The Chat would keep rebuilding
  what v2 carries, and Adroit's session host would be built on extensions
  v2 replaces.
- Drop v1. Agents that speak only v1 could no longer be run.

## Consequences

- With acp-adapter, prompts are answered when taken in, resent prompts are
  recognised by their key, and the session reports its own state.
- Bumping the SDK is one step across acp-adapter, adroit-chat and the
  Adroit session host.
- A v1-only agent is started twice: once to learn it speaks v1.
