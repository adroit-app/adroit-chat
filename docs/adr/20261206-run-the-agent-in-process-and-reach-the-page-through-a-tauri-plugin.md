# Run the agent in-process and reach the page through a Tauri plugin

Status: Superseded by
20261212-serve-any-host-of-the-chat-from-the-adroit-chat-crate.md.

## Context

The desktop window shows one agent's session in the Chat, a web component.
Something has to run the agent and speak ACP to it as the client, and the
Chat's page has to reach that client. acp-adapter is a Rust library as well
as a program, and Adroit, a Tauri app, is to embed the same Chat.

## Decision

The window is a Tauri app whose Rust side runs the agent through
acp-adapter in-process and is the ACP client. A Rust library, `adroit-chat`,
holds that client and a Tauri plugin: the commands the Chat's page calls
and a channel of the agent's messages, carried as ACP's own JSON, and the
page itself under the plugin's scheme. The page turns them back into an ACP
v1 connection and gives it to the Chat through `fromV1`. Another Tauri app
embeds the Chat by registering the same plugin.

## Alternatives considered

- Run `acp-adapter` as a subprocess and speak ACP over its stdio. One more
  program to install and keep in step, for nothing the library lacks.
- Carry the raw JSON-RPC stream to the page and run an ACP client there.
  The page would hold the connection's lifetime and the agent's questions,
  which a page reload loses, and Adroit could not share the client.
- An app with its own commands rather than a plugin. A host embedding the
  Chat would have to merge them into its own command handler.

## Consequences

- `adroit-chat claude` needs only Claude Code; the program serves Claude
  Code's permission tool itself, started again with a marker argument.
- What crosses the bridge is ACP's own messages; the page and the Rust side
  agree on a small envelope around them, pinned by tests on both sides.
- The crates take acp-adapter by path until it is published.
