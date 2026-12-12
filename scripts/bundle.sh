#!/usr/bin/env bash
# Bundles the app for this platform as a GitHub release attaches it, into
# <dir> (dist by default):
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
# macOS signs with APPLE_SIGNING_IDENTITY when it is set, ad hoc otherwise.
set -euo pipefail

dir="${1:-dist}"
root="$PWD"

for page in crates/adroit-chat-app/ui/dist/index.html crates/adroit-chat-app/ui/dist/start.html; do
  if [ ! -f "$page" ]; then
    echo "error: $page is missing: build the pages first (\`just ui\`)" >&2
    exit 1
  fi
done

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

out="$root/target/release/bundle"
rm -rf "$out"
(cd crates/adroit-chat-app && "${tauri[@]}" build --ci --bundles "$bundles")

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
