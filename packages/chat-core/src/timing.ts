import { isQuiet } from "./layout.ts";
import { isProgress } from "./progress.ts";
import { isOver } from "./reduce.ts";
import type { Entry, Span, ToolEntry, TurnEntry } from "./state.ts";
import { toolLine, toolNote } from "./text.ts";

/** A duration in the fewest characters that still read: `0.4s`, `12s`, `1m 05s`, `1h 02m`. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 10) return `${(Math.floor(seconds * 10) / 10).toFixed(1)}s`;
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(Math.floor(seconds % 60)).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * A duration in whole seconds, as a status counts on and a turn sums up:
 * `6s`, `12s`, `1m 05s`, `1h 02m`.
 */
export function formatElapsed(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return seconds < 60 ? `${seconds}s` : formatDuration(seconds * 1000);
}

/** The local time of day `ms` (since the epoch) fell at, on a 24-hour clock: `15:26`. */
export function formatClock(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** What a turn came to, for the line under it. */
export interface TurnSummary {
  /** How long it took (ms); none while it runs, or when either end is not known. */
  took: number | null;
  /** How many tool calls it ran, the agent's own machinery and progress rows left out. */
  tools: number;
  /** When it ended (ms since the epoch); none while it runs, or when not known. */
  endedAt: number | null;
}

/**
 * What `turn` came to: the entries after it up to the next turn are its own.
 * `index`, where the turn is in `entries`, spares looking for it.
 */
export function turnSummary(
  entries: readonly Entry[],
  turn: TurnEntry,
  index = entries.indexOf(turn),
): TurnSummary {
  let tools = 0;
  for (let i = index + 1; i < entries.length; i++) {
    const e = entries[i] as Entry;
    if (e.kind === "turn") break;
    if (e.kind === "tool" && !isQuiet(e) && !isProgress(e)) tools++;
  }
  const startedAt = turn.times?.startedAt ?? null;
  const endedAt = turn.times?.endedAt ?? null;
  const took = startedAt !== null && endedAt !== null ? endedAt - startedAt : null;
  return { took, tools, endedAt };
}

/**
 * When `tool` started and ended: by the agent's own times when it gave them;
 * a progress row by the start it told and, once over, its last word; else as
 * measured here.
 */
export function toolTimes(tool: ToolEntry): Span | undefined {
  const { progress, times } = tool;
  if (times?.agent || progress?.startedAt === undefined) return times;
  const told = tool.status === "completed" || tool.status === "failed";
  return { startedAt: progress.startedAt, endedAt: told ? progress.at : null, agent: false };
}

/**
 * How long `tool` took, or has run so far at `now` (ms since the epoch):
 * by its `toolTimes`.
 * Unknown for a call this Chat first saw already finished, and for one over
 * with no time it ended at.
 */
export function toolDuration(tool: ToolEntry, now: number): number | null {
  const times = toolTimes(tool);
  if (!times) return null;
  if (times.startedAt === null) return null;
  if (times.endedAt === null && isOver(tool)) return null;
  return (times.endedAt ?? now) - times.startedAt;
}

const same = (text: string) =>
  text
    .toLowerCase()
    .replace(/[`\s]+/g, " ")
    .trim();

/**
 * What a tool's row says after its title: what the agent said the call is
 * for, as text, when it adds to the title; else the call's line, as code,
 * when the title does not already say it; else nothing.
 */
export function toolDetail(tool: ToolEntry): { text: string; code: boolean } | null {
  const title = same(tool.title);
  const note = toolNote(tool);
  if (note) return title.includes(same(note)) ? null : { text: note, code: false };
  const line = toolLine(tool);
  return line && !title.includes(same(line)) ? { text: line, code: true } : null;
}
