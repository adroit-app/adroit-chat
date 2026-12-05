#!/usr/bin/env bash
# Runs the web half of `just ci` in a throwaway vitro VM, so the visual
# tests, which open a local port, never run on the workstation, and copies
# back the screenshots they took: the baselines, and any diffs.
#
# The baselines are taken in this image; compared in another, fonts differ.
set -euo pipefail

image="${1:-linux}"
vm="$(vitro run "$image")"
trap 'vitro destroy "$vm"' EXIT

status=0
vitro exec --sync . "$vm" --script scripts/ci-guest.sh || status=$?
vitro cp "$vm:stories/__screenshots__" stories/ || true
vitro cp "$vm:.vitest-attachments" . || true
exit "$status"
