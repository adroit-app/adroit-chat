# Serve any host of the Chat from the adroit-chat crate

Status: Accepted. Supersedes
20261206-run-the-agent-in-process-and-reach-the-page-through-a-tauri-plugin.md
and 20261206-publish-what-a-host-embeds-and-keep-the-app-unpublished.md.

## Context

The `adroit-chat` crate was built for the adroit-chat window: a Tauri
window that runs the agent in its own process, holds one session, and shows
the Chat's page the crate served. Adroit runs agents on a machine that may
be remote, under a host that serves one session to several windows, and
draws the Chat from a page of its own. It could take nothing from the
crate, so what the crate gave the adroit-chat window Adroit lacked or would
write again.

## Decision

The crate holds what any host of the Chat needs, and nothing only the
adroit-chat window needs:

- the agents and how each is run, as an ACP agent any client connects to;
- an ACP client that runs one session in the host's process;
- every request the Chat's page makes of its host, with the services that
  answer it, the ones that need the page's window among them, carried by
  whatever the host chooses.

The Tauri plugin, the window's pages and its connection to them belong to
the adroit-chat window, and live and ship with it. A release publishes the
crate, without a page, and the npm packages any host builds its page from.

## Alternatives considered

- Leave the crate to the adroit-chat window and let Adroit write its own.
  The agents, the completion rules and the services would be written twice
  and drift apart, and the Chat would behave differently in the two apps.
- Keep the Tauri plugin and the page in the crate behind features. Adroit
  takes neither, so they would be one app's code published as a library,
  with a release step to build the page into the package.

## Consequences

- Adroit's session host can run the agents the crate describes, and its
  apps can serve the Chat's requests with the crate's services.
- A request the crate adds is served by every host that serves the crate's
  requests by name, without code of its own.
- The requests that need a window take it as any windowing library gives
  it, and a host that serves none of them builds without GUI libraries.
- `@adroit-app/chat-tauri` is the window's own and is not published.
