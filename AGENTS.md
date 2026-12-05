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
- **No local ports on a workstation.** `just storybook` and `just visual`
  open one; run the visual tests through `just ci-vm`, in a vitro VM.

## Quality gate

Run `just ci` before reporting a change as done. CI runs the same recipe. On
a workstation, `just check` runs all of it but the visual tests, and
`just ci-vm` runs the whole of it in a VM.

## Layout

| Path | What lives there |
| --- | --- |
| `packages/chat-core/` | ACP client-side state: the reducer, the transcript layout rules, the controller and the connection interface |
| `packages/chat-ui/` | `<adroit-chat>`, the Lit web component, and its Markdown rendering |
| `packages/fake-agent/` | a scripted ACP agent that plays scenarios with realistic timing |
| `stories/`, `.storybook/` | Storybook: one story per scenario, and the visual tests run from them |
| `scripts/` | scripts the justfile runs |
| `src-tauri/` | (coming) the desktop app that embeds the component with `acp-adapter` |
| `docs/` | concept, ADRs, specs |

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
| `tooling` | `justfile`, `package.json`, `bun.lock`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `scripts/`, `.envrc.sample`, `.gitattributes`, `.gitignore` |
| `deps` | dependency updates |

Add a row when a new area appears.
