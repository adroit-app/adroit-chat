# Run `nix develop` (or use direnv) first so every tool is on PATH.

set shell := ["bash", "-euo", "pipefail", "-c"]

# List the recipes.
default:
    @just --list

# Install the dependencies the lockfile pins.
install:
    bun install --frozen-lockfile

# Format every source.
fmt:
    bunx biome format --write .
    nixfmt flake.nix

# Check formatting without changing files.
fmt-check:
    bunx biome format .
    nixfmt --check flake.nix

# Lint with every warning as an error.
lint:
    bunx biome lint --error-on-warnings .

# Type-check every package, the stories and the configs.
typecheck:
    bunx tsc --noEmit -p .

# Run the unit tests.
test:
    bunx vitest run --project unit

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

# Play every story in Chromium and compare it with its screenshots. Opens a
# local port, so on a workstation run it through `just ci-vm`.
visual *args: playwright-pin
    bunx vitest run --project storybook {{ args }}

# Everything CI runs that opens no port.
check: fmt-check lint typecheck test storybook-build

# Everything CI runs.
ci: check visual

# `just ci` in a throwaway vitro VM, the image the screenshots were taken in
# (docs/spec/visual-tests.md), with the screenshots it wrote copied back.
ci-vm image="linux":
    vitro run --rm --sync . {{ image }} -- sh scripts/ci-vm.sh
