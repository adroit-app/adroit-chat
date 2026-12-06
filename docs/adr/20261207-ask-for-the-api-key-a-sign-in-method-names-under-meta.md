# Ask for the API key a sign-in method names under _meta

Status: Accepted

## Context

Gemini CLI offers a sign-in with a Gemini API key. It marks that method
with an `api-key` entry in the method's `_meta`, and takes the key only as
`_meta["api-key"]` of the `authenticate` request. ACP has no field for a
method that needs something typed by the user: its methods are the agent's
own, run in a terminal, or a type of an implementation's own, and `_meta`
keys mean only what the two sides agree on. A Chat that sends no `_meta`
leaves the method unusable.

## Decision

The Chat recognises `api-key` in a sign-in method's `_meta` as the method
asking for an API key, whatever agent offers it. It asks the user for the
key and sends it under `_meta["api-key"]` with the sign-in request. The key
goes with that one request; the window keeps it nowhere and shows it to no
one.

## Alternatives considered

- Recognise Gemini CLI by name. Another agent that adopts the same `_meta`
  key would not be asked, and the agent's name says nothing about a method.
- Leave the method to the environment, as Gemini CLI also reads
  `GEMINI_API_KEY`. The user would have to restart the window with the key
  set, and the method shown would still fail when chosen.
- Keep the key for the next session. The window would then be a store of
  secrets to protect; the agent already keeps what it needs.

## Consequences

- A sign-in request may carry `_meta`, from the page through the plugin to
  the agent.
- An agent's `api-key` entry is read as this convention; when ACP defines a
  way for a method to ask for input, the Chat moves to it.
