# adroit-chat

A chat window for any coding agent that speaks the Agent Client Protocol.

```ts
import "@adroit-app/chat-ui";
import { fromV1 } from "@adroit-app/chat-core";

const chat = document.createElement("adroit-chat");
chat.theme = "dark";
chat.cwd = "/path/to/project";
chat.connection = fromV1(session); // or an ACP v2 ChatConnection as it is
document.body.append(chat);
```

`<adroit-chat>` shows one ACP session: the transcript of what the agent said
and did, the asks it waits on, the plan, the prompts it holds, and a composer
to prompt it. Its only input is a connection to the session. What it takes
and promises is in [docs/spec/adroit-chat.md](docs/spec/adroit-chat.md).

The repository is <https://github.com/adroit-app/adroit-chat>.

## Install

Not published yet. Inside this repository the packages are Bun workspaces:

| Package | What it is |
| --- | --- |
| `@adroit-app/chat-core` | the view model of a session, its controller, and the ACP v1 adapter |
| `@adroit-app/chat-ui` | the `<adroit-chat>` element |
| `@adroit-app/fake-agent` | a scripted agent for the design and the tests |

## Usage

`just storybook` opens Storybook with every scenario the fake agent plays,
at its end or live, in light and dark; its toolbar switches the theme and
its controls set the rendering policy. It serves on a local port.

`just shots` builds Storybook and takes a screenshot of every story in both
themes into `dist/shots/`, from the build opened from disk, without a port.

## Development

Enter the development shell with `nix develop` (or copy `.envrc.sample` to
`.envrc` and `direnv allow`), then:

```sh
just install  # the dependencies bun.lock pins
just fmt      # format every source
just check    # format check, lint, types, unit tests, Storybook build
just ci       # all of the above, and every story played in Chromium
just ci-vm    # `just ci` and the screenshot comparison, in a vitro VM
```

The stories run in Chromium through a local port, so on a workstation they
run in a throwaway vitro VM (`just ci-vm`). The screenshots they are
compared with are taken there, in vitro's `linux` image, and only compare in
that image.

The design lives in [docs/concept.md](docs/concept.md), the decisions behind it
in [docs/adr/](docs/adr/), and the behaviour it promises in
[docs/spec/](docs/spec/).

## License

MIT. See [LICENSE](LICENSE).
