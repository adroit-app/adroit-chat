# Run `nix develop` (or use direnv) first so every tool is on PATH.

set shell := ["bash", "-euo", "pipefail", "-c"]

# The checkout of acp-adapter the crates take by path until it is published.
acp_adapter := "../acp-adapter"

# List the recipes.
default:
    @just --list

# Install the dependencies the lockfile pins.
install:
    bun install --frozen-lockfile

# Fail, saying why, when the acp-adapter checkout the crates build with is missing.
acp-adapter:
    @test -f {{ acp_adapter }}/crates/acp-adapter/Cargo.toml || { echo "error: {{ acp_adapter }} is missing. The crates take acp-adapter by path until it is on crates.io: clone https://github.com/adroit-app/acp-adapter beside this checkout." >&2; exit 1; }

# Format every source.
fmt: acp-adapter
    bunx biome format --write .
    nixfmt flake.nix
    cargo fmt --all

# Check formatting without changing files.
fmt-check: fmt-check-web fmt-check-rust

fmt-check-web:
    bunx biome format .
    nixfmt --check flake.nix

fmt-check-rust: acp-adapter
    cargo fmt --all --check

# Lint with every warning as an error.
lint: lint-web lint-rust

lint-web:
    bunx biome lint --error-on-warnings .

lint-rust: acp-adapter
    cargo clippy --workspace --all-targets -- -D warnings

# Type-check every package, the stories, the app's page and the configs.
typecheck:
    bunx tsc --noEmit -p .

# Run the unit tests.
test: test-web test-rust

test-web:
    bunx vitest run --project unit

test-rust: acp-adapter
    cargo test --workspace

# The npm `playwright` must be the version of the browsers the dev shell
# carries (flake.nix).
playwright-pin:
    test "$(node -p 'require("playwright/package.json").version')" = "$PLAYWRIGHT_DRIVER_VERSION"

# Start Storybook to look at every scenario (opens a local port).
storybook:
    bunx storybook dev --port 6006

# Build Storybook as static files into dist/storybook.
storybook-build:
    bunx storybook build --quiet --output-dir dist/storybook

# Play every story in Chromium, in both themes. Opens a local port: on a
# workstation, run it through `just ci-vm`.
stories *args: playwright-pin
    bunx vitest run --project 'storybook-*' {{ args }}

# `just stories`, each story compared with its screenshot. The baselines come
# from the vitro image README.md names, so this runs there (`just ci-vm`).
visual *args: playwright-pin
    SCREENSHOTS=1 bunx vitest run --project 'storybook-*' {{ args }}

# Everything CI runs that opens no port.
check: fmt-check lint typecheck test storybook-build package stamp-check workflows

# `just check` without the Rust crates, which need the acp-adapter checkout.
check-web: fmt-check-web lint-web typecheck test-web storybook-build npm-package stamp-check

# Everything CI runs: every story is played, but compared with its screenshot
# only in the VM (`just ci-vm`), where the baselines were taken.
ci: check stories

# The web half of `just ci` and the screenshot comparison in a throwaway vitro
# VM of `image`, the one the screenshots are taken in (README.md), with the
# screenshots it wrote copied back.
ci-vm image="linux":
    scripts/ci-vm.sh {{ image }}

# Screenshots of every story in both themes from the static build, opened from
# disk (no port), into dist/shots, for a person to look at.
shots *stories: storybook-build
    node scripts/shots.mjs {{ stories }}

# Build the pages the crates embed: the Chat's, and the app's start form.
ui:
    bunx vite build --config crates/adroit-chat/ui/vite.config.ts --logLevel warn
    bunx vite build --config crates/adroit-chat-app/ui/vite.config.ts --logLevel warn

# The npm packages, in dependency order: each one's build reads the
# declarations of those before it.
npm_packages := "chat-core chat-ui chat-tauri session-start"

# Build the npm packages: JavaScript and declarations into each one's dist/.
packages:
    for p in {{ npm_packages }}; do rm -rf "packages/$p/dist" && bunx tsc -p "packages/$p/tsconfig.build.json"; done

# The packages and the crate as the release publishes them, checked before a
# release depends on them.
package: npm-package crate-package

# The npm packages staged into dist/npm as `npm publish` would pack them:
# every export packed, JavaScript and declarations and no source, and no
# `workspace:` dependency left.
npm-package: packages
    node scripts/npm-packages.mjs dist/npm

# The crate's package must carry the Chat's built page, and build from its
# package alone as `cargo publish` verifies it. The build is skipped, saying
# so, while acp-adapter is taken by path.
crate-package: acp-adapter ui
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
build: acp-adapter ui
    cd crates/adroit-chat-app && bunx tauri build

# Run the app from source with `args`: `just run -- claude`.
# Bundle the app for this platform into dist/, as a release attaches it: the
# disk image on macOS, the .deb and .AppImage on Linux, the installer on
# Windows. Needs the pages built (`just ui`). A release runs it outside the
# Nix shell, so nothing it ships refers into /nix/store.
bundle: acp-adapter
    scripts/bundle.sh dist

[positional-arguments]
run *args: acp-adapter ui
    if [ "${1:-}" = "--" ]; then shift; fi; cargo run -p adroit-chat-app -- "$@"
