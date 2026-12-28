import { formatDuration, type Progress, type ProgressState } from "@adroit-app/chat-core";
import type { IconName } from "./icons.ts";

const grouped = new Intl.NumberFormat("en-US");

/**
 * How much of the bar succeeded, and how much after it failed, each from 0
 * to 1 and never past its end together; none without a total.
 */
export function barShares({ done, failed, total }: Progress): {
  done: number;
  failed: number;
} | null {
  if (total === null) return null;
  const succeeded = Math.min(done, total);
  return { done: succeeded / total, failed: Math.min(failed, total - succeeded) / total };
}

/** The bar in words, for a screen reader. */
export function handledText({ done, failed, total }: Progress): string {
  const handled = grouped.format(done + failed);
  const counted = total === null ? handled : `${handled} of ${grouped.format(total)}`;
  return failed > 0 ? `${counted}, ${grouped.format(failed)} failed` : counted;
}

const HOUR = 3_600_000;

/** What a row says `ms` after its work last told anything new. */
export function silentFor(ms: number): string {
  return `No update for ${ms < HOUR ? `${Math.floor(ms / 60_000)}m` : formatDuration(ms)}`;
}

/** What the names of the failures leave to say; none when they name every one. */
export function failuresUnnamed({ failed, failures }: Progress): string | null {
  if (failed === 0 && failures.length === 0) return "Nothing failed";
  const left = failed - failures.length;
  if (left <= 0) return null;
  return failures.length === 0
    ? `${grouped.format(left)} failed, their names not told`
    : `and ${grouped.format(left)} more`;
}

/** The mark of how the work of a row stands. */
export function progressIcon(state: ProgressState): IconName {
  const icons = {
    running: "loader",
    silent: "loader",
    done: "check",
    failed: "x",
    stopped: "ban",
    "cut-off": "ban",
  } as const;
  return icons[state];
}
