# Draw a tool's text content as Markdown

Status: Accepted

## Context

A tool's output was never drawn as Markdown, on the ground that it was not
known to be Markdown. ACP v2 says otherwise: text in a text content block
should be rendered as CommonMark wherever the block appears, tool call
content included, and only plain-text fields (titles, labels, names,
messages) are not. A subagent's report or a fetched page came back as
Markdown and was shown as a code block of its source.

## Decision

The default tool renderer draws a tool's text content as Markdown, under
the same safety policy as the agent's messages. What is code stays code:
terminals, embedded text resources whose type is not Markdown, diffs, and
raw output that comes with no content.

## Alternatives considered

- Keep text content plain and let hosts opt in per tool. Every host would
  have to know which tools speak Markdown, which ACP already answers.
- Guess from the text whether it is Markdown. Guesses misfire both ways;
  the protocol states the rule.

## Consequences

- An agent sends command output as a fenced block or a plain-text
  resource to keep it code; acp-adapter does.
- A host can still draw a tool's output its own way through its renderer.
