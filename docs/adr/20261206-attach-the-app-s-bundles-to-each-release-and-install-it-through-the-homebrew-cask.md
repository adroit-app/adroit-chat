# Attach the app's bundles to each release, and install it through the Homebrew cask

Status: Accepted

## Context

The adroit-chat window could only be built from this repository, which needs
Nix, Bun, Rust and a checkout of acp-adapter. It is published to no registry
(see 20261206-publish-what-a-host-embeds-and-keep-the-app-unpublished.md).
Adroit's other apps are installed from the disk image their release attaches,
through the Homebrew tap adroit-app/homebrew-tap, which a release updates by
dispatching to it.

## Decision

A published GitHub release attaches the app bundled for each platform it is
built for, with a checksum per bundle, and moves the cask `adroit-chat` in
adroit-app/homebrew-tap to the macOS disk image. The macOS app is signed by
the self-signed identity Adroit's apps share, and not notarized.

## Alternatives considered

- Notarize the app with an Apple Developer ID. It needs a paid membership
  the project does not hold; the cask lifts the quarantine instead, as
  Adroit's does.
- Leave the app to be built from source. Every user would need the whole
  development toolchain.

## Consequences

- A release's assets arrive well after the release itself.
- Every update is signed by the same identity, so macOS keeps what users
  let the app do.
- Gatekeeper refuses the quarantined app; installing it outside Homebrew
  means lifting the quarantine by hand.
- Releasing needs the organization's signing secrets and its token for
  dispatching to the tap.
