#!/usr/bin/env bash
# Bundles the app for this platform as a GitHub release attaches it, into
# <dir> (dist by default), as `bundle.sh [<dir> [<target>]]`:
#
#   macOS    adroit-chat_<version>_aarch64.dmg, holding Adroit Chat.app
#   Linux    the .deb and the .AppImage
#   Windows  the NSIS installer, adroit-chat_<version>_x64-setup.exe
#
# Tauri names a bundle after the product, "Adroit Chat"; the copies here are
# named adroit-chat instead, since a release asset's name has no spaces.
#
# The version is the one in Cargo.toml, which a release stamps first. The
# pages must be built already (`just ui`): without them the app would carry
# the page that says to build them. A release runs this outside the Nix
# shell, with rustup, so nothing it ships refers into /nix/store.
#
# With <target>, a Rust target triple, it compiles nothing and bundles the
# executable already in target/<target>/release, as a release does for macOS
# with the one cross-built on Linux. That one is built in the Nix shell and
# checked there (scripts/check-darwin-program.pl).
#
# macOS signs with APPLE_SIGNING_IDENTITY when it is set, ad hoc otherwise.
set -euo pipefail

dir="${1:-dist}"
target="${2:-}"
root="$PWD"

if [ -n "$target" ]; then
  release="$root/target/$target/release"
  program="$release/adroit-chat"
  if [ ! -f "$program" ]; then
    echo "error: $program is missing: build it first" >&2
    exit 1
  fi
  # A workflow artifact does not keep the mode.
  chmod +x "$program"
  # Zig's linker records its own newest SDK rather than the one it was given
  # (SDKROOT in flake.nix). AppKit and WebKit choose behaviour by that number,
  # so record the real one, before Tauri signs the executable.
  if [ "$target" = aarch64-apple-darwin ]; then
    vtool -set-build-version macos 11.0 26.1 -replace -output "$program" "$program"
  fi
else
  release="$root/target/release"
  for page in crates/adroit-chat-app/ui/dist/index.html crates/adroit-chat-app/ui/dist/start.html; do
    if [ ! -f "$page" ]; then
      echo "error: $page is missing: build the pages first (\`just ui\`)" >&2
      exit 1
    fi
  done
fi

# The CLI the lockfile pins, on Bun: from node_modules in the development
# shell, otherwise at the same version from npm, as on a release runner, which
# installs nothing.
if [ -x "$root/node_modules/.bin/tauri" ]; then
  tauri=(bun --bun "$root/node_modules/.bin/tauri")
else
  version="$(perl -ne 'if (m{"\@tauri-apps/cli": \["\@tauri-apps/cli@([0-9][^"]*)"}) { print $1; exit }' bun.lock)"
  if [ -z "$version" ]; then
    echo "error: bun.lock pins no @tauri-apps/cli" >&2
    exit 1
  fi
  tauri=(bunx --bun "@tauri-apps/cli@$version")
fi

# Only the formats this platform attaches. MSI is left out because WiX
# refuses a version with a pre-release part, which every CI build has; RPM
# is left out for the same reason.
case "$(uname -s)" in
Darwin)
  bundles=app,dmg
  export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:--}"
  ;;
Linux) bundles=deb,appimage ;;
MINGW* | MSYS* | CYGWIN*) bundles=nsis ;;
*)
  echo "error: no bundle for $(uname -s)" >&2
  exit 1
  ;;
esac

out="$release/bundle"
rm -rf "$out"
if [ -n "$target" ]; then
  (cd crates/adroit-chat-app && "${tauri[@]}" bundle --ci --target "$target" --bundles "$bundles")
else
  (cd crates/adroit-chat-app && "${tauri[@]}" build --ci --bundles "$bundles")
fi

mkdir -p "$dir"
shopt -s nullglob
found=0
for f in "$out"/dmg/*.dmg "$out"/deb/*.deb "$out"/appimage/*.AppImage "$out"/nsis/*-setup.exe; do
  name="$(basename "$f")"
  name="${name//Adroit Chat/adroit-chat}"
  if [[ "$name" == *" "* ]]; then
    echo "error: $name: a release asset's name has no spaces" >&2
    exit 1
  fi
  cp "$f" "$dir/$name"
  echo "$dir/$name"
  found=1
done
if [ "$found" = 0 ]; then
  echo "error: tauri built no bundle into $out" >&2
  exit 1
fi
