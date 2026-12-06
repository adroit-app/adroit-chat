#!/usr/bin/env bash
# Runs the web half of `just ci` and the screenshot comparison in a throwaway
# vitro VM, so the stories, which open a local port, never run on the
# workstation. Copies back the screenshots and diffs of the stories that did
# not match.
#
# With `baselines`, writes every story's baseline there instead and copies
# them back into stories/__screenshots__. The baselines belong to one image:
# compared in another, fonts and rendering differ.
set -euo pipefail

image="${1:-linux}"
mode="${2:-check}"
# Named here rather than read back from `vitro run`, whose stdout is a
# sentence about the VM, not its name.
vm="adroit-chat-ci-$$"
trap 'vitro destroy "$vm" || true' EXIT
vitro run --name "$vm" "$image" >/dev/null

# `--sync` copies the checkout into a folder of the same name in the guest's
# home, where a relative `vitro cp` path starts.
guest="$(basename "$PWD")"
status=0
vitro exec --sync . --script scripts/ci-guest.sh "$vm" "$mode" || status=$?
if [ "$mode" = baselines ]; then
  # A run that failed wrote no screenshot for the stories that failed: keep
  # the baselines there are rather than replace them with part of a set.
  if [ "$status" -eq 0 ]; then
    rm -rf stories/__screenshots__
    vitro cp "$vm:$guest/stories/__screenshots__" stories/
  fi
else
  rm -rf .vitest/attachments
  mkdir -p .vitest
  vitro cp "$vm:$guest/.vitest/attachments" .vitest/ || true
fi
exit "$status"
