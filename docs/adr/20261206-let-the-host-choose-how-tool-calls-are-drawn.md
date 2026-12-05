# Let the host choose how tool calls are drawn

Status: Accepted

## Context

By default a tool call's input is drawn as shell or JSON and its output as
JSON or plain text, never as Markdown: a tool's output is not known to be
Markdown, and drawing it as such would misread it. A host often knows
better for its own tools: a documentation tool returns Markdown, a query
tool returns SQL, a chart tool returns numbers worth a picture.

## Decision

The host may give the Chat a function that is shown each tool call and
returns how its input and output are drawn: plain, as code in a language,
as JSON, as Markdown under the Chat's policy with options over it, as a
diff, or as an element the host built. Whatever it leaves out is drawn the
default way.

## Alternatives considered

- A list of rules matching tool names. Names differ between agents, and a
  function can match on anything a call carries, kind and title included.

## Consequences

- Hosts can draw their own tools without changing the Chat.
- Markdown from a tool is rendered with the same safety as the agent's.
