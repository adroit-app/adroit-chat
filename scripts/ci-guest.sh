#!/bin/sh
# Inside the VM: install Nix when the image has none, then run the gate in
# the flake's dev shell. Run outside CI, Vitest writes the screenshots a
# first run lacks and compares the rest. The Rust crates open no port, so
# they are left to the workstation (`just check`) rather than built twice.
set -eu
if ! command -v nix >/dev/null 2>&1; then
  curl -fsSL https://nixos.org/nix/install | sh -s -- --no-daemon
fi
. "$HOME/.nix-profile/etc/profile.d/nix.sh"
nix --extra-experimental-features "nix-command flakes" develop -c sh -c 'just install && just check-web && just stories && just visual'
