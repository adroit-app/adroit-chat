# Run `nix develop` (or use direnv) first so every tool is on PATH.
#
# JavaScript runs on Bun alone; the dev shell carries no Node. The CLIs'
# shebangs name `node`, so each is run as a file, `bun --bun
# node_modules/.bin/<cli>`, which ignores the shebang. Not `bunx --bun`: it
# reaches Bun only through a `node` link it writes under /private/tmp, which
# a sandbox may forbid, and then falls back to whatever `node` is on PATH.

set shell := ["bash", "-euo", "pipefail", "-c"]

# List the recipes.
default:
    @just --list

# Install the dependencies the lockfile pins.
install:
    bun install --frozen-lockfile

# Format every source.
fmt:
    bun --bun node_modules/.bin/biome format --write .
    nixfmt flake.nix
    cargo fmt --all

# Check formatting without changing files.
fmt-check: fmt-check-web fmt-check-rust

fmt-check-web:
    bun --bun node_modules/.bin/biome format .
    nixfmt --check flake.nix

fmt-check-rust:
    cargo fmt --all --check

# Lint with every warning as an error.
lint: lint-web lint-rust

lint-web:
    bun --bun node_modules/.bin/biome lint --error-on-warnings .

lint-rust:
    cargo clippy --workspace --all-targets -- -D warnings
    cargo clippy -p adroit-chat --all-targets -- -D warnings
    cargo clippy -p adroit-chat --all-targets --features neovim -- -D warnings

# Type-check every package, the stories, the app's page and the configs.
typecheck:
    bun --bun node_modules/.bin/tsc --noEmit -p .

# Run the unit tests.
test: test-web test-rust

test-web:
    bun --bun node_modules/.bin/vitest run --project unit

test-rust:
    cargo test --workspace
    cargo test -p adroit-chat --lib host
    cargo test -p adroit-chat --features neovim --lib neovim
    cargo test -p adroit-chat --features neovim --test neovim

# The npm `playwright` must be the version of the browsers the dev shell
# carries (flake.nix).
playwright-pin:
    test "$(bun -p 'require("playwright/package.json").version')" = "$PLAYWRIGHT_DRIVER_VERSION"

# Start Storybook to look at every scenario (opens a local port).
storybook:
    bun --bun node_modules/.bin/storybook dev --port 6006

# Build Storybook as static files into dist/storybook.
storybook-build:
    bun --bun node_modules/.bin/storybook build --quiet --output-dir dist/storybook

# Play every story in Chromium, in both themes. Opens a local port: on a
# workstation, run it through `just ci-vm`.
stories *args: playwright-pin
    bun --bun node_modules/.bin/vitest run --project 'storybook-*' {{ args }}

# `just stories`, each story compared with its screenshot in
# stories/__screenshots__. The baselines were taken in vitro's `linux` image
# and compare only there, so this runs in it (`just ci-vm`). A story without
# a baseline fails; the screenshot it took goes to .vitest/attachments, never
# into the baselines.
visual *args: playwright-pin
    SCREENSHOTS=1 bun --bun node_modules/.bin/vitest run --project 'storybook-*' --update=none {{ args }}

# `just visual`, writing each story's screenshot as its baseline, whether one
# was there or not. For the vitro image the baselines belong to
# (`just ci-vm-baselines`); look the new ones over before keeping them.
visual-baselines *args: playwright-pin
    SCREENSHOTS=1 bun --bun node_modules/.bin/vitest run --project 'storybook-*' --update=all {{ args }}

# Everything CI runs that opens no port.
check: fmt-check lint typecheck test storybook-build package stamp-check workflows

# `just check` without the Rust crates, for the VM, which leaves them to the
# workstation.
check-web: fmt-check-web lint-web typecheck test-web storybook-build npm-package stamp-check

# Everything CI runs: every story is played, but compared with its screenshot
# only in the VM (`just ci-vm`), where the baselines were taken.
ci: check stories

# The web half of `just ci` and the screenshot comparison (`just visual`) in a
# throwaway vitro VM of `image`, the one the baselines were taken in. The
# screenshots and diffs of the stories that did not match are copied back
# into .vitest/attachments.
ci-vm image="linux":
    scripts/ci-vm.sh {{ image }}

# Write every story's baseline in a throwaway vitro VM of `image`
# (`just visual-baselines`) and copy them back into stories/__screenshots__.
ci-vm-baselines image="linux":
    scripts/ci-vm.sh {{ image }} baselines


# Screenshots of every story in both themes from the static build, opened from
# disk (no port), into dist/shots, for a person to look at.
shots *stories: storybook-build
    bun scripts/shots.mjs {{ stories }}

# Draw the app icon files anew, after changing scripts/icon.mjs. macOS only.
icons: playwright-pin
    bun scripts/icon.mjs

# Build the pages the app embeds: the Chat's, the start form, Preferences and
# the image viewer.
ui:
    bun --bun node_modules/.bin/vite build --config crates/adroit-chat-app/ui/vite.config.ts --logLevel warn

# The npm packages, in dependency order: each one's build reads the
# declarations of those before it.
npm_packages := "chat-core chat-ui"

# Build the npm packages: JavaScript and declarations into each one's dist/.
packages:
    for p in {{ npm_packages }}; do rm -rf "packages/$p/dist" && bun --bun node_modules/.bin/tsc -p "packages/$p/tsconfig.build.json"; done

# The packages and the crate as the release publishes them, checked before a
# release depends on them.
package: npm-package crate-package

# The npm packages staged into dist/npm as `npm publish` would pack them:
# every export packed, JavaScript and declarations and no source, and no
# `workspace:` dependency left.
npm-package: packages
    bun scripts/npm-packages.mjs dist/npm

# The crate's package must carry the Chat's built page, and build from its
# package alone as `cargo publish` verifies it.
crate-package:
    perl scripts/check-crate-package.pl

# Stamp a copy of the manifests the way a release does, so a placeholder the
# release workflow would no longer find fails here.
stamp-check:
    tmp=$(mktemp -d) && cp Cargo.toml Cargo.lock "$tmp" && for p in packages/*/; do mkdir -p "$tmp/$p" && cp "$p/package.json" "$tmp/$p"; done && perl scripts/stamp-version.pl 0.0.0-ci "$tmp"

# Workflow files: syntax and expression errors, then security smells.
workflows:
    actionlint
    zizmor --min-severity low --config .github/zizmor.yml .

# Build the app, bundled for this platform, into target/release/bundle.
build: ui
    cd crates/adroit-chat-app && bun --bun ../../node_modules/.bin/tauri build

# Run the app from source with `args`: `just run -- claude`.
# Bundle the app for this platform into dist/, as a release attaches it: the
# disk image on macOS, the .deb and .AppImage on Linux, the installer on
# Windows. Needs the pages built (`just ui`). A release runs it outside the
# Nix shell, so nothing it ships refers into /nix/store.
bundle:
    scripts/bundle.sh dist

# `just bundle` around the executable already built for `target`, such as the
# one `just darwin-program` cross-builds, without compiling anything.
bundle-program target:
    scripts/bundle.sh dist {{ target }}

[positional-arguments]
run *args: ui
    if [ "${1:-}" = "--" ]; then shift; fi; cargo run -p adroit-chat-app -- "$@"

# Compile and link Apple-specific Rust code on Linux, without running it.
darwin: ui
    cargo zigbuild --locked --workspace --all-targets --target aarch64-apple-darwin

# Cross-build the executable a release bundles for macOS, with the feature
# `tauri build` turns on. Needs the pages built (`just ui`).
darwin-program:
    test -f crates/adroit-chat-app/ui/dist/index.html
    cargo zigbuild --release --locked -p adroit-chat-app --bins --features tauri/custom-protocol --target aarch64-apple-darwin
    perl scripts/check-darwin-program.pl target/aarch64-apple-darwin/release/adroit-chat
