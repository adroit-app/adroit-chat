# Publish the packages as compiled modules that keep Vite's asset imports

Status: Accepted

## Context

The packages are TypeScript, and import icons, styles, WebAssembly and
script bundles through Vite's asset imports (`?raw`, `?url`, `?inline`).
`@arto-app/markdown`, which the Chat renders Markdown with, ships its sources
and relies on Vite the same way, so a host that builds the Chat already
builds with Vite. In this repository, Storybook, Vitest and the pages' builds
read the packages' sources directly.

## Decision

Each published package is its sources compiled module by module to
JavaScript with declarations, keeping the asset imports for the host's Vite
build to resolve. The workspace keeps resolving the sources; only the
published manifest points at the compiled modules.

## Alternatives considered

- Bundle each package with its assets inlined. The script bundles and the
  WebAssembly, several megabytes, would be inlined into the module as data,
  and a host could no longer serve them as files.
- Publish the TypeScript sources, as `@arto-app/markdown` does. A host
  would have to compile this repository's TypeScript with its settings.

## Consequences

- A host builds the packages with Vite.
- The published manifest differs from the one in git: its exports and its
  `workspace:` dependencies are rewritten when the packages are staged.
