# Render Markdown with arto-markdown, under a policy the host sets

Status: Accepted

## Context

What an agent writes is not trusted: a document it read can lead it to
write markup that restyles the window, or an image address that carries
what it read to someone else. Adroit Desktop renders agent text with
arto-markdown, with raw HTML escaped, remote media dropped and math off, as
agents write `$` for shells. Other hosts of the Chat may trust their agents
more, or need what the defaults leave out.

## Decision

The Chat renders Markdown with arto-markdown's WebAssembly build, which it
carries in its bundle, under a policy the host may loosen: raw HTML, remote
and local images, code highlighting, math, diagrams and HTML embeds. Every
default is the safe choice.

## Alternatives considered

- A JavaScript Markdown library. Its output, its safety rules and its
  extensions would differ from Adroit Desktop's and Arto's, which render the
  same text.
- A fixed policy. A host that renders text it trusts could not show it as
  written.

## Consequences

- The Chat's bundle carries about 2 MB of WebAssembly, loaded without a
  fetch, so it works where nothing can be fetched.
- Loosening a policy is the host's decision and visible in its code.
