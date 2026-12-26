import {
  type BackgroundEnd,
  formatClock,
  formatElapsed,
  type Instant,
  type SessionPhase,
  type SessionStatus,
  type Span,
  type TurnSummary,
} from "@adroit-app/chat-core";
import type { IconName } from "./icons.ts";

/** The time a prompt shows at its corner; none when it was not timed, as in a replay. */
export function promptClock(at: Instant | undefined): string | null {
  return at ? formatClock(at.time) : null;
}

/**
 * What the line under a finished turn says, part by part; none when neither
 * how long it took nor when it ended is known, since a count alone tells
 * nothing a reader scrolling back looks for.
 */
export function turnLine(summary: TurnSummary): string[] | null {
  if (summary.took === null && summary.endedAt === null) return null;
  const parts: string[] = [];
  if (summary.took !== null) parts.push(`Took ${formatElapsed(summary.took)}`);
  if (summary.tools > 0) parts.push(`${summary.tools} ${summary.tools === 1 ? "tool" : "tools"}`);
  if (summary.endedAt !== null) parts.push(formatClock(summary.endedAt));
  return parts;
}

/** What a session's head says of it: the glyph that marks it, the word, the colour it means, and how long it has been so. */
export interface SessionMark {
  glyph: IconName;
  word: string;
  tone: "run" | "wait" | null;
  elapsed: string | null;
}

const MARKS: Record<SessionPhase, Omit<SessionMark, "elapsed">> = {
  working: { glyph: "loader", word: "Working", tone: "run" },
  compacting: { glyph: "loader", word: "Compacting", tone: "run" },
  "needs-you": { glyph: "bell", word: "Needs you", tone: "wait" },
  "your-turn": { glyph: "circle", word: "Your turn", tone: null },
};

/** How `status` reads at `now` (ms since the epoch); the user's turn is not counted. */
export function sessionMark(status: SessionStatus, now: number): SessionMark {
  const counted = status.phase !== "your-turn" && status.since !== null;
  return {
    ...MARKS[status.phase],
    elapsed: counted ? formatElapsed(now - (status.since ?? now)) : null,
  };
}

/**
 * How long a subagent ran, or has run at `now` while it is `running`, and
 * when it started; none unknown.
 */
export function subagentTimes(
  times: Span | undefined,
  now: number,
  running: boolean,
): { elapsed: string | null; started: string | null } {
  const startedAt = times?.startedAt ?? null;
  if (startedAt === null) return { elapsed: null, started: null };
  const until = times?.endedAt ?? (running ? now : null);
  return {
    elapsed: until === null ? null : formatElapsed(until - startedAt),
    started: formatClock(startedAt),
  };
}

const ENDED: Record<BackgroundEnd["state"], string> = {
  done: "finished in the background",
  failed: "failed in the background",
  ended: "cut off when the session closed",
};

/** What the quiet line where background work ended says after its name, part by part. */
export function backgroundEndLine(end: BackgroundEnd): string[] {
  const parts = [ENDED[end.state]];
  if (end.elapsed !== null) parts.push(formatElapsed(end.elapsed));
  if (end.endedAt !== null) parts.push(formatClock(end.endedAt));
  return parts;
}
