# Give each window its own session, bound by the host

Status: Accepted

## Context

The app ran one agent's session in one window, and the plugin was
registered with that session. A user who wants a second agent, or the same
agent in another folder, had to start the program again, and the plugin
could not serve a second Chat page in the same app.

## Decision

The app holds one session per window: a new window starts a session of its
own, and closing a window ends only its session. The plugin is registered
without a session; the host binds a session to a window, and each Chat page
reaches the session bound to its window. Which windows exist and when they
open is the host's.

## Alternatives considered

- One window with a tab per session. The Chat would have to know about
  other sessions, and tabs duplicate what the system's windows already do.
- Several sessions in one Chat, switched within it. `<adroit-chat>` shows
  one ACP session; holding several would make it a session manager.
- Start the program again for each window. Each copy would have its own
  menu bar, settings watcher and Dock icon.

## Consequences

- A host that embeds the plugin binds its session to the window it opens,
  instead of passing it when registering the plugin.
- The plugin's commands and events are addressed by the calling window.
- A session ends with its window, not only with the app.
