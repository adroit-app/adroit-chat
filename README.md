# adroit-chat

[![crates.io](https://img.shields.io/crates/v/adroit-chat.svg?label=adroit-chat)](https://crates.io/crates/adroit-chat)
[![npm](https://img.shields.io/npm/v/@adroit-app/chat-core.svg?label=chat-core)](https://www.npmjs.com/package/@adroit-app/chat-core)
[![npm](https://img.shields.io/npm/v/@adroit-app/chat-ui.svg?label=chat-ui)](https://www.npmjs.com/package/@adroit-app/chat-ui)

A chat window for any coding agent that speaks the
[Agent Client Protocol](https://agentclientprotocol.com).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/conversation-dark.png">
  <img alt="The Chat answering a question with a Mermaid diagram and a code block" src="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/conversation-light.png">
</picture>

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

## What it does

- Draws the agent's replies as Markdown: code coloured, tables, and Mermaid
  diagrams. Raw HTML, images and math follow a policy the host sets.
- Shows each tool call as a row by its kind, opened to what it did: an
  edit as a diff, a command with its output, a subagent as a card of its
  latest steps.
- Puts what the agent asks in the composer's place, a permission or a form,
  answered by its buttons or their numbers; a rejection can say why.
- Keeps the plan and the prompts sent while the agent works below the
  transcript, and sends a prompt into the work running when the agent can.
- Attaches images to a prompt, and comes in light and dark.

<table>
<tr>
  <td width="50%">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/edits-dark.png">
      <img alt="Two edits drawn as diffs" src="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/edits-light.png">
    </picture><br>
    Edits as diffs
  </td>
  <td width="50%">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/tool-output-dark.png">
      <img alt="A subagent's review and a test run with its output" src="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/tool-output-light.png">
    </picture><br>
    Commands with their output
  </td>
</tr>
<tr>
  <td width="50%">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/permission-dark.png">
      <img alt="A permission ask in the composer's place, with numbered options" src="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/permission-light.png">
    </picture><br>
    An ask in the composer's place
  </td>
  <td width="50%">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/plan-dark.png">
      <img alt="The agent's plan under the transcript while it works" src="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/plan-light.png">
    </picture><br>
    The plan, kept up to date
  </td>
</tr>
</table>

The window, started without an agent, opens on the first prompt, over the
folder to work in, the agent, and the session there to continue, if any:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/session-start-dark.png">
  <img alt="The start screen: the folder, the agent and the session to continue, over the Chat's composer" src="https://raw.githubusercontent.com/adroit-app/adroit-chat/main/docs/images/session-start-light.png" width="480">
</picture>

## The window

```sh
adroit-chat claude [--model <model>] [--resume <session>]
adroit-chat codex [--model <model>] [--resume <thread>]
adroit-chat gemini|qwen|pi [--model <model>] [--resume <session>]
adroit-chat opencode|goose|antigravity [--resume <session>]
adroit-chat --acp -- <agent that speaks ACP>…
```

Adroit Chat, started as `adroit-chat`, opens a window with the Chat on one agent's session, in the
current folder (or `--cwd <dir>`). `claude` runs your own Claude Code,
`codex` your own Codex, and `gemini`, `opencode`, `goose`, `qwen`, `antigravity` and `pi`
your own Gemini CLI, OpenCode, Goose, Qwen Code, Antigravity CLI and Pi, installed and set
up as you use them, through
[acp-adapter](https://github.com/adroit-app/acp-adapter) inside the program;
`--acp` runs any agent that speaks ACP. Started with no agent, as from Finder,
it opens a start form to choose the agent and the folder; File › New Window
opens another window, each with its own session. The composer's keys can be set in a
settings file, `settings.toml`; where it lives and what it holds is in
[docs/spec/app.md](docs/spec/app.md). The agents you set up are kept in
`agents.toml`, which Adroit shares
([docs/spec/agents-and-folders.md](docs/spec/agents-and-folders.md)).
Settings… opens a Preferences window over both files.

## Install

The window, on macOS (Apple silicon), with its `adroit-chat` command:

```sh
brew install --cask adroit-app/tap/adroit-chat
```

Each [release](https://github.com/adroit-app/adroit-chat/releases) carries
the window's bundles, with a `.sha256` for each: the disk image for macOS
(Apple silicon), the `.deb` and `.AppImage` for Linux (x86_64, aarch64), and
the installer for Windows (x86_64). The app is signed by a self-signed
certificate and not notarized; the cask lifts the quarantine Gatekeeper
would refuse it under. It can also be built from this repository (see
Development), with `just build` for the bundled app or
`just run -- claude` to run it from source.

What a host embeds the Chat with is published at each release; what a
host runs with them, and the requests its page makes of it, are in
[docs/spec/host.md](docs/spec/host.md):

| Package | What it is | Published to |
| --- | --- | --- |
| `@adroit-app/chat-core` | the view model of a session, its controller, the ACP v1 adapter, and the requests the Chat makes of its host | [![npm](https://img.shields.io/npm/v/@adroit-app/chat-core.svg?label=chat-core)](https://www.npmjs.com/package/@adroit-app/chat-core) |
| `@adroit-app/chat-ui` | the `<adroit-chat>` element | [![npm](https://img.shields.io/npm/v/@adroit-app/chat-ui.svg?label=chat-ui)](https://www.npmjs.com/package/@adroit-app/chat-ui) |
| `adroit-chat` | what a host of the Chat runs: the agents, an ACP client, and the services the Chat asks of its host, a window's among them | [![crates.io](https://img.shields.io/crates/v/adroit-chat.svg?label=adroit-chat)](https://crates.io/crates/adroit-chat) |
| `@adroit-app/fake-agent` | a scripted agent for the design and the tests | no |
| `@adroit-app/chat-tauri` | the window's connection to its Tauri plugin | no |
| `@adroit-app/preferences` | the window's Preferences page | no |
| `@adroit-app/session-start` | the window's start form | no |
| `adroit-chat-app` | the window | the release's assets, and the Homebrew cask |

The npm packages are JavaScript with declarations, and keep the Vite asset
imports of their sources (`?raw`, `?url`, `?inline`), as
[arto-markdown](https://github.com/arto-app/arto-markdown)
(`@arto-app/markdown`), which renders the Chat's Markdown, does: a host
builds them with Vite.

Inside this repository the packages are Bun workspaces whose exports name
their TypeScript sources, and the crates are a Cargo workspace.

## Usage

The Storybook of main is published at
<https://adroit-app.github.io/adroit-chat/>.

`just storybook` opens Storybook with every scenario the fake agent plays,
at its end or live, in light and dark; its toolbar switches the theme and
its controls set the rendering policy. It serves on a local port.

`just shots` builds Storybook and takes a screenshot of every story in both
themes into `dist/shots/`, from the build opened from disk, without a port.

## Development

Enter the development shell with `nix develop` (or
copy `.envrc.sample` to `.envrc` and `direnv allow`), which carries Bun,
Rust and, on Linux, the libraries Tauri builds against, and:

```sh
just install  # the dependencies bun.lock pins
just fmt      # format every source
just check    # format check, lint, types, unit tests (TS and Rust), Storybook build,
              # the packages as a release publishes them, the version stamp, the workflows
just ci       # all of the above, and every story played in Chromium
just ci-vm    # the web half of `just ci` and the screenshot comparison, in a vitro VM
just ci-vm-baselines  # write every story's screenshot baseline anew, in a vitro VM
just ui       # build the pages the window embeds: the Chat's, the start form, Preferences, the image viewer
just package  # the npm packages staged into dist/npm, and the crate's package, checked
just build    # the bundled app, into target/release/bundle
just bundle   # what a release attaches for this platform, into dist/ (after `just ui`)
just run -- claude  # the app from source
just run -- codex   # the same with Codex
```

`nix develop .#agents` is the same shell with the agents the window runs
(Claude Code, Codex, Gemini CLI, OpenCode, Goose, Qwen Code and Pi), at the
versions nixpkgs carries, to try them with `just run`. Each still needs your
own sign-in; CI never runs them.

The stories run in Chromium through a local port, so on a workstation they
run in a throwaway vitro VM (`just ci-vm`). There each story is also
compared, in both themes, with its baseline in `stories/__screenshots__`; the
screenshots and diffs of those that differ come back into
`.vitest/attachments`. The baselines are taken in vitro's `linux` image and
only compare in that image, so GitHub CI plays the stories without comparing
them. A story with no baseline fails the comparison. When a change means to
alter how stories look, or adds one, `just ci-vm-baselines` takes every
baseline anew in that image; look the changed PNGs over before keeping them.

### CI platforms

Routine CI runs on Linux. It also compiles and links Darwin Rust binaries
and tests on Linux with `nix develop .#cross -c just darwin`; this does not
run the resulting programs. The cross shell pins Zig through nixpkgs and a
checksum-verified macOS SDK, with macOS 11 as the deployment target.

Use the **Native verification** workflow on the intended branch to run the
macOS tests and app bundle. There is no scheduled native build. Run it before releasing
changes that need native execution coverage; a Linux cross-build cannot
verify AppKit, system integration or runtime behavior.

Routine bundles cover Linux. Releases still build and sign the
macOS app and create its DMG on macOS.

Windows installer checks are available through the manually dispatched
**Native Windows verification** workflow. Routine CI does not acquire a
Windows runner; release Windows artifacts remain supported.

### Releasing

Write the notes and publish a GitHub release with a new tag `vX.Y.Z` on
main. The release workflow stamps that version over the manifests' `0.0.0`,
then publishes the `adroit-chat` crate to
crates.io, and the npm packages to npm, their `workspace:` dependencies
pinned to the same version. Both go through trusted publishing; no token is
stored. It also bundles the window for each platform, outside Nix, signs the
macOS app by the identity "lambdalisue Release" (from the organization's
secrets `MACOS_SIGNING_P12` and `MACOS_SIGNING_PASSWORD`), attaches the
bundles and their checksums to the release, and dispatches to
[adroit-app/homebrew-tap](https://github.com/adroit-app/homebrew-tap), which
moves `Casks/adroit-chat.rb` to the disk image. CI bundles the same way on
every pull request, signed ad hoc. Nothing is committed for a release: the
tag is the only record of the version.

Dependabot keeps the crates, the Bun packages and the actions current,
except `agent-client-protocol` and `playwright`, which move by hand; a weekly
workflow does the same for `flake.lock`.

The design lives in [docs/concept.md](docs/concept.md), the decisions behind it
in [docs/adr/](docs/adr/), and the behaviour it promises in
[docs/spec/](docs/spec/).

## License

MIT. See [LICENSE](LICENSE).
