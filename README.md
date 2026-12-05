# adroit-chat

A chat window for any coding agent that speaks the Agent Client Protocol.

```html
<script type="module">
  import "@adroit-app/chat-ui";
  const chat = document.querySelector("adroit-chat");
  chat.connection = myAcpSession; // a ChatConnection, see below
</script>
<adroit-chat theme="dark"></adroit-chat>
```

`<adroit-chat>` shows one ACP session: the transcript of what the agent said
and did, a composer to prompt it, and the asks it is waiting on. Its only
input is a connection:

```ts
import type { ChatConnection } from "@adroit-app/chat-core";

const connection: ChatConnection = {
  sessionId,
  prompt: (prompt) => agent.prompt({ sessionId, prompt }),
  cancel: () => agent.cancel({ sessionId }),
  connect(client) {
    // Route the agent's session/update, session/request_permission and
    // elicitation/create calls for this session to `client`.
    return () => {/* stop routing */};
  },
};
```

## Install

Not published yet. Inside this repository the packages are Bun workspaces.

## Usage

`just storybook` opens Storybook with every scenario the fake agent plays,
in light and dark, each playable live.

## Development

Enter the development shell with `nix develop` (or copy `.envrc.sample` to
`.envrc` and `direnv allow`), then:

```sh
just install  # the dependencies bun.lock pins
just fmt      # format every source
just check    # format check, lint, types, unit tests, Storybook build
just ci       # all of the above and the visual tests (opens a local port)
just ci-vm    # `just ci` inside a throwaway vitro VM
```

The design lives in [docs/concept.md](docs/concept.md), the decisions behind it
in [docs/adr/](docs/adr/), and the behaviour it promises in
[docs/spec/](docs/spec/).

## License

MIT. See [LICENSE](LICENSE).
