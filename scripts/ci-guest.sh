#!/bin/sh
# Inside the VM: install Nix when the image has none, then, in the flake's dev
# shell, run the web half of the gate and compare every story with its
# baseline (`just visual`), or, given `baselines`, write the baselines
# (`just visual-baselines`). The Rust crates open no port, so they are left to
# the workstation (`just check`) rather than built twice.
set -eu
mode="${1:-check}"
if ! command -v nix >/dev/null 2>&1; then
  curl -fsSL https://nixos.org/nix/install | sh -s -- --no-daemon
fi
. "$HOME/.nix-profile/etc/profile.d/nix.sh"
case "$mode" in
check) run='just install && just check-web && just stories && just visual' ;;
baselines) run='just install && just visual-baselines' ;;
*)
  echo "ci-guest.sh: unknown mode $mode" >&2
  exit 2
  ;;
esac
export NIX_CONFIG="extra-experimental-features = nix-command flakes"
# Nix runs Git to fetch the flake's rust-overlay, and the image may have none.
# Not apt's: an image just booted may hold apt's lock.
nix shell --inputs-from . nixpkgs#git -c nix develop -c sh -c "$run"
