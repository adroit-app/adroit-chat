# Publish what a host embeds, and keep the app unpublished

Status: Superseded by
20261212-serve-any-host-of-the-chat-from-the-adroit-chat-crate.md.

## Context

A host such as Adroit embeds the Chat through the `adroit-chat` crate and the
npm packages its page is built from. The adroit-chat window is a program
built from this repository. Both registries are published to through trusted
publishing, which stores no token and cannot create a name that does not
exist yet. The crate embeds the Chat's built page, which git does not track.

## Decision

A published GitHub release publishes, at the tag's version, the `adroit-chat`
crate with the Chat's built page in its package, and the npm packages a host
builds its page from. The app crate and the packages that serve only this
repository (the fake agent, the window's Preferences) are not published.

## Alternatives considered

- Publish the app crate too. Its name would have to be claimed by hand first,
  and `cargo install` cannot produce the bundled app.
- Have the crate build the page itself. Every host's build would need Bun and
  this repository's TypeScript.

## Consequences

- A host takes the crate and the packages at one version.
- A release builds the page before packaging, and CI checks that the package
  carries it.
- The crate is first published once acp-adapter is on crates.io, since a
  package cannot take a dependency by path.
