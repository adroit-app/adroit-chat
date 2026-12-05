# Attach images in the Chat and leave showing them to the host

Status: Accepted

## Context

A coding agent reads screenshots and diagrams the user gives it, and
sends images back in its replies and its tools' output. Choosing a file
differs by host: a browser has a file input, the desktop window has the
system's dialog. Showing an image larger than the transcript allows does
too: the desktop window can open a window of its own, Adroit has its own
viewer, and a page in a browser has neither.

## Decision

The Chat attaches images itself: it takes them from its attach button,
from files dropped on it and from pasting, refuses what the agent cannot
take, scales them down before they are sent and sends them as ACP image
content. Where the files come from is the host's when it says so, through
a hook the Chat calls in place of its file input. An image the user opens
goes to the host as an event and a callback, as files and links do; only
when no host handles it does the Chat show it over itself.

## Alternatives considered

- Leave attaching to the host, as a host's own input does. Every host
  would rebuild the same checks, scaling and strip, and the built-in
  composer could take no images.
- Show every image in the Chat itself. A window of its own, or Adroit's
  viewer, cannot be offered from inside a web component.

## Consequences

- An agent that takes no images gets none: attaching is turned off.
- The desktop window registers a file dialog and opens images in windows
  of their own; a host that does nothing still gets a working Chat.
- What is sent is smaller than what was attached when the image is large.
