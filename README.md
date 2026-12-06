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

## The window

```sh
adroit-chat claude [--model <model>] [--resume <session>]
adroit-chat codex [--model <model>] [--resume <thread>]
adroit-chat --acp -- <agent that speaks ACP>…
```

Adroit Chat, started as `adroit-chat`, opens a window with the Chat on one agent's session, in the
current folder (or `--cwd <dir>`). `claude` runs your own Claude Code and
`codex` your own Codex, installed and signed in, through
[acp-adapter](https://github.com/adroit-app/acp-adapter) inside the program;
`--acp` runs any agent that speaks ACP. Started with no agent, as from Finder,
it opens a start form to choose the agent and the folder; File › New Window
opens another window, each with its own session. The composer's keys can be set in a
settings file; where it lives and what it holds is in
[docs/spec/app.md](docs/spec/app.md). Settings… opens a Preferences window over that
file; a folder and agent picker when started without arguments is still
to come.

Not released yet: build it from this repository (see Development), with
`just build` for the bundled app or `just run -- claude` to run it from
source.

## Install

Not published yet. Inside this repository the packages are Bun workspaces:

| Package | What it is |
| --- | --- |
| `@adroit-app/chat-core` | the view model of a session, its controller, and the ACP v1 adapter |
| `@adroit-app/chat-ui` | the `<adroit-chat>` element |
| `@adroit-app/fake-agent` | a scripted agent for the design and the tests |
| `@adroit-app/chat-tauri` | the Chat's connection to the `adroit-chat` Tauri plugin |

The Rust crates are a Cargo workspace: `adroit-chat`, the library and Tauri
plugin another Tauri app embeds the Chat with, and `adroit-chat-app`, the
window.

## Usage

The Storybook of main is published at
<https://adroit-app.github.io/adroit-chat/>.

`just storybook` opens Storybook with every scenario the fake agent plays,
at its end or live, in light and dark; its toolbar switches the theme and
its controls set the rendering policy. It serves on a local port.

`just shots` builds Storybook and takes a screenshot of every story in both
themes into `dist/shots/`, from the build opened from disk, without a port.

## Development

The crates take acp-adapter by path until it is on crates.io: clone
<https://github.com/adroit-app/acp-adapter> beside this checkout
(`../acp-adapter`). Then enter the development shell with `nix develop` (or
copy `.envrc.sample` to `.envrc` and `direnv allow`), which carries Bun,
Node, Rust and, on Linux, the libraries Tauri builds against, and:

```sh
just install  # the dependencies bun.lock pins
just fmt      # format every source
just check    # format check, lint, types, unit tests (TS and Rust), Storybook build
just ci       # all of the above, and every story played in Chromium
just ci-vm    # the web half of `just ci` and the screenshot comparison, in a vitro VM
just ui       # build the Chat's page the adroit-chat crate embeds
just build    # the bundled app, into target/release/bundle
just run -- claude  # the app from source
just run -- codex   # the same with Codex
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
