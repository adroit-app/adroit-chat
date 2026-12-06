#!/usr/bin/env bash
# Runs the web half of `just ci` in a throwaway vitro VM, so the visual
# tests, which open a local port, never run on the workstation, and copies
# back the screenshots they took: the baselines, and any diffs.
#
# The baselines are taken in this image; compared in another, fonts differ.
set -euo pipefail

image="${1:-linux}"
# Named here rather than read back from `vitro run`, whose stdout is a
# sentence about the VM, not its name.
vm="adroit-chat-ci-$$"
trap 'vitro destroy "$vm" || true' EXIT
vitro run --name "$vm" "$image" >/dev/null

# `--sync` copies the checkout into a folder of the same name in the guest's
# home, where a relative `vitro cp` path starts.
guest="$(basename "$PWD")"
status=0
vitro exec --sync . --script scripts/ci-guest.sh "$vm" || status=$?
vitro cp "$vm:$guest/stories/__screenshots__" stories/ || true
vitro cp "$vm:$guest/.vitest-attachments" . || true
exit "$status"
