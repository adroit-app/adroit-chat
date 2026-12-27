# Link a path written in a reply only where the host finds it

Status: Accepted

## Context

Agents write absolute paths in their replies as plain text, and the user
wants to open them. A file's name may hold spaces, Japanese and brackets, and
so does the sentence around it: in `/w/slack.md（draft）` the brackets are a
remark, in `/w/list（1st）.md` they are the name. The text alone does not say
where the path ends. The host already answers which paths are there
(`20261207-resolve-a-path-that-names-no-file-through-a-finder-the-host-opts-into.md`).

## Decision

The Chat takes every place an absolute path in a reply may end, asks the
host's file finder which of those paths are there, and links the longest.
Without a finder, or where nothing is found, the text stays text.

## Alternatives considered

- Read the end from the text by a pattern. Whichever way it treats spaces
  and brackets, it cuts some names short and takes words into others.
- Link what looks like a path and look for it when it is clicked. The link
  would still have to end somewhere, and paths that open would look the same
  as those that do not.

## Consequences

- A link in a reply means that the file was there.
- The host is asked about files the user has not clicked, chosen by what the
  agent wrote.
- Links appear a moment after the text they are in.
