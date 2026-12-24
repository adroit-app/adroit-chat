# adroit-chat

A chat window for any coding agent that speaks the Agent Client Protocol.

## How it is built

- **Test first.** Red → green → refactor. Write the failing test before the
  code that makes it pass.
- **Each layer holds one thing.** Put a fact in the one layer that owns it,
  and nowhere else.

  | Layer | Holds |
  | --- | --- |
  | `docs/concept.md` | what this is and for whom |
  | `docs/adr/` | one decision and why it was made |
  | `docs/spec/` | the behaviour users and other components can rely on |
  | Tests | the details that pin the behaviour down: rules, boundaries, tables |
  | Code | how it is done |
  | Commits | why a change was made |
  | Comments | why it is not done another way |

  Before writing, fixing or reviewing a record, read `docs/adr/README.md`;
  before writing, fixing or reviewing a spec, read `docs/spec/README.md`.
  Follow their writing order.
- **Dependencies are current.** Before adding or bumping one, look up its
  latest release in the registry. Do not copy a version from memory or from
  another repository. The one exception is `playwright`, which follows the
  Chromium the dev shell carries (`just playwright-pin`).
- **The contract is ACP.** Types come from `@agentclientprotocol/sdk`
  (its `/unstable` entry, for usage, notices, compaction and subagents). Take
  what a tool does from its `kind` and `title`; never guess it from a name.
- **State has no UI.** `chat-core` holds the reducer and the controller and
  is tested without a browser; `chat-ui` draws its state and nothing else.
- **The Rust side is a Cargo workspace.** It lives in `crates/*` beside the
  TypeScript packages in `packages/*`, and takes acp-adapter, a separate
  repository, as a crate dependency from crates.io.
  `agent-client-protocol` is pinned exactly, with the same pin as the
  acp-adapter release it takes, since it serves ACP v2 behind an unstable feature: bumping it
  moves acp-adapter, adroit-chat and the Adroit session host together.
- **JavaScript runs on Bun alone.** Start a package's CLI with
  `bun --bun node_modules/.bin/<cli>` and a script with `bun`; the dev shell has no Node. Only the release's npm
  publish uses npm, from the `publish` shell, for provenance and trusted
  publishing.
- **No local ports on a workstation.** `just storybook`, `just stories`,
  `just visual` and `just visual-baselines` open one; run them through
  `just ci-vm` and `just ci-vm-baselines`, in a vitro VM.
  `just shots` takes screenshots from the static build without one.

## Quality gate

Run `just ci` before reporting a change as done. Routine CI runs the same recipe on Linux.
Darwin compilation runs on Linux with `nix develop .#cross -c just darwin`;
macOS execution checks are requested through the Native verification workflow. On
a workstation, `just check` runs all of it but the visual tests, and
`just ci-vm` runs the web half of it, with the visual tests, in a VM.

## Layout

| Path | What lives there |
| --- | --- |
| `packages/chat-core/` | the Chat's view model of an ACP session: the reducer, the transcript layout rules, the controller, the connection interface and the ACP v1 adapter; and, under `host`, the requests the Chat makes of its host over a transport the host supplies |
| `packages/chat-ui/` | `<adroit-chat>`, the Lit web component, and its Markdown rendering; the input contract its prompt is written through, and the inputs that fill it: its own, and Neovim run by the host (`prompt-neovim`) |
| `packages/chat-tauri/` | the adroit-chat window's connection to its Tauri plugin: its transport, the session it runs as a connection for the Chat, and the settings it sends; not published |
| `packages/fake-agent/` | a scripted ACP agent, v2 and v1 with or without acp-adapter's extensions, that plays scenarios with realistic timing |
| `packages/preferences/` | `<adroit-preferences>`, the adroit-chat window's Preferences page over its `settings.toml` and the `agents.toml` it shares with Adroit: the sections, their fields and how a change is written |
| `packages/session-start/` | `<adroit-session-start>`, the screen a session starts from: the Chat before its session, with a form for the folder, the agent and the session to continue, and `<adroit-session-picker>`, the sessions in a folder to continue one, for the host to start |
| `stories/`, `.storybook/` | Storybook: one story per scenario, and the visual tests run from them |
| `scripts/` | scripts the justfile runs |
| `crates/adroit-chat/` | the Rust library any host of the Chat takes, in parts: the agents, each an ACP connection any client takes; an in-process ACP client; and every request a page makes of its host, with the services that answer it; those beside a window (the file dialog, the clipboard, the share sheet) with the `window` feature; and prompts written in Neovim beside the page, with the `neovim` feature |
| `crates/adroit-chat-app/` | the Tauri application: window, its Tauri plugin (the session bound to each window, and the host's requests passed to the crate), its pages (`ui/`: the Chat's, the start form, Preferences, the image viewer), bundle, icons (`just icons` draws them), settings (`settings.toml`, the default agent among them), the `agents.toml` it shares with Adroit, the folders used lately and command-line arguments; its binary is `adroit-chat` (`adroit-chat claude`, `adroit-chat codex`), and started without an agent it opens a start form; each window holds one session |
| `docs/` | concept, ADRs, specs |
| `docs/images/` | the README's screenshots, light and dark, from `just shots`; the README links them by absolute URL, since crates.io and npm show it too, and no package ships them |

## Language

- README, docs and commit messages: English
- Code comments, log and error messages: English

## Commits

Scoped Commits:

```
<scope>: <description>

<why this change is needed>
```

- The scope names where the change is, from the table below. Several scopes
  are joined with `, `; a change across the whole tree uses `treewide`.
- The description starts in lower case, has no trailing period, and stays
  within 72 characters.
- The body explains why. The code shows how; the tests show what.
- A release commit is `release: vX.Y.Z`.
- A breaking change says so in the body and carries a `BREAKING CHANGE:`
  trailer.

| Scope | Covers |
| --- | --- |
| `chat-core` | `packages/chat-core/` |
| `chat-ui` | `packages/chat-ui/` |
| `fake-agent` | `packages/fake-agent/` |
| `stories` | `stories/`, `.storybook/` |
| `docs` | `docs/concept.md`, `README.md`, `AGENTS.md`, `LICENSE` |
| `adr` | `docs/adr/` |
| `spec` | `docs/spec/` |
| `ci` | `.github/` |
| `nix` | `flake.nix`, `flake.lock` |
| `tooling` | `justfile`, `package.json`, `bun.lock`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `scripts/`, `.envrc.sample`, `.gitattributes`, `.gitignore` |
| `chat-tauri` | `packages/chat-tauri/` |
| `preferences` | `packages/preferences/` |
| `session-start` | `packages/session-start/` |
| `adroit-chat` | `crates/adroit-chat/` |
| `adroit-chat-app` | `crates/adroit-chat-app/` |
| `deps` | dependency updates |

Add a row when a new area appears.
