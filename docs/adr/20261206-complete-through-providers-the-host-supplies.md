# Complete through providers the host supplies

Status: Accepted

## Context

The composer completes the agent's slash commands, and should complete
paths with `@`. The Chat runs in a webview; in Adroit the files it would
complete are on another machine. A path the user names also has to reach
the agent, which reads `@path` in text only by convention, while ACP has a
content block, `resource_link`, that every agent takes.

## Decision

Completion goes through providers: a trigger, and a function that answers
a query with items. The Chat's own `/` command completion is one of them,
built on the same public interface, and the host adds its own, such as
paths. A path taken from a completion is sent both as `@path` in the text,
as the user wrote it, and as a `resource_link` beside it.

## Alternatives considered

- Let the Chat list files itself. It cannot in a browser, and in Adroit the
  files are not where the Chat runs.
- Complete commands inside the Chat and offer providers only for the rest.
  A host could not do for its own completions what the commands do, nor
  replace them.
- Send paths only as `resource_link`, taking `@path` out of the text. The
  prompt would no longer read as the user wrote it, in the transcript or to
  an agent that reads the text.
- Send paths only as text. An agent would have to guess what `@` means.

## Consequences

- The window lists files in Rust, under the session's folder, as Git sees
  them; Adroit lists them on its own machine.
- A host's own input can ask the same providers.
- A path names a file twice in a prompt, once as text and once as a link.
