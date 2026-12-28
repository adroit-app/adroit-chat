import type { ChatState, Entry, ToolEntry } from "./state.ts";

/** How long work under way can tell nothing new, in ms, before its row says so. */
export const PROGRESS_SILENCE = 120_000;

/** How far the work of a tool call is, as its `_meta.adroitChat.progress` last told. */
export interface Progress {
  /** How many items succeeded. */
  done: number;
  /** How many failed; with `done`, how many are handled. */
  failed: number;
  /** How many there are; null when not known. */
  total: number | null;
  /** What is being handled. */
  now: string | null;
  /** The names of what failed, as many as were told. */
  failures: string[];
  /** When the work last told of itself, in ms since the epoch. */
  at: number;
  /** When it started, in ms since the epoch. */
  startedAt?: number;
  /** It ended before all of it was handled. */
  stopped: boolean;
}

/**
 * How the work of a progress row stands: `silent` while it is under way and
 * has told nothing new for `PROGRESS_SILENCE`; `cut-off` when the connection
 * closed on it.
 */
export type ProgressState = "running" | "silent" | "done" | "failed" | "stopped" | "cut-off";

/** The progress an update carries; none when it carries none, or one that does not read. */
export function progressIn(update: object): Progress | null {
  const told = recordIn(recordIn(recordIn(recordIn(update)?._meta)?.adroitChat)?.progress);
  if (!told) return null;
  const { done, failed, total, now, at, startedAt, failures = [], stopped = false } = told;
  if (!isCount(done) || !isCount(failed)) return null;
  if (total !== null && !(isCount(total) && total > 0)) return null;
  if (now !== null && typeof now !== "string") return null;
  if (!isTime(at) || !(startedAt === undefined || isTime(startedAt))) return null;
  if (!isNames(failures) || typeof stopped !== "boolean") return null;
  return {
    done,
    failed,
    total,
    now,
    failures,
    at,
    ...(startedAt === undefined ? {} : { startedAt }),
    stopped,
  };
}

/** A tool call drawn as a progress row. */
export type ProgressEntry = ToolEntry & { progress: Progress };

/** Whether `entry` is a progress row: told by the host beside the agent's work, not part of it. */
export function isProgress(entry: Entry | undefined): entry is ProgressEntry {
  return entry?.kind === "tool" && entry.progress !== undefined;
}

export function progressState({ status, progress }: ProgressEntry, now: number): ProgressState {
  switch (status) {
    case "completed":
      return "done";
    case "failed":
      return progress.stopped ? "stopped" : "failed";
    case "cancelled":
      return "cut-off";
    default:
      return now - progress.at >= PROGRESS_SILENCE ? "silent" : "running";
  }
}

/** The progress rows of the conversation whose work is not over, in their order. */
export function progressUnderWay(state: ChatState): ProgressEntry[] {
  return state.entries.filter(
    (e): e is ProgressEntry =>
      isProgress(e) && ["running", "silent"].includes(progressState(e, e.progress.at)),
  );
}

const grouped = new Intl.NumberFormat("en-US");

/** How many items are handled of how many; the count alone without a total, or once every one succeeded. */
export function handledCount({ status, progress }: ProgressEntry): string {
  const { done, failed, total } = progress;
  const handled = grouped.format(done + failed);
  if (total === null || (status === "completed" && done === total)) return handled;
  return `${handled} / ${grouped.format(total)}`;
}

function recordIn(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

const isTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isNames = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");
