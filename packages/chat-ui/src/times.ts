import {
  formatClock,
  formatElapsed,
  type Instant,
  type SessionPhase,
  type SessionStatus,
  type Span,
  type TurnSummary,
} from "@adroit-app/chat-core";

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

/** What a session's head says of it: the word, the colour it means, and how long it has been so. */
export interface SessionMark {
  word: string;
  tone: "run" | "wait" | null;
  elapsed: string | null;
}

const MARKS: Record<SessionPhase, { word: string; tone: SessionMark["tone"] }> = {
  working: { word: "Working", tone: "run" },
  compacting: { word: "Compacting", tone: "run" },
  "needs-you": { word: "Needs you", tone: "wait" },
  "your-turn": { word: "Your turn", tone: null },
};

/** How `status` reads at `now` (ms since the epoch); the user's turn is not counted. */
export function sessionMark(status: SessionStatus, now: number): SessionMark {
  const { word, tone } = MARKS[status.phase];
  const counted = status.phase !== "your-turn" && status.since !== null;
  return { word, tone, elapsed: counted ? formatElapsed(now - (status.since ?? now)) : null };
}

/** How long a subagent has run, counting on at `now` while it runs, and when it started; none unknown. */
export function subagentTimes(
  times: Span | undefined,
  now: number,
): { elapsed: string | null; started: string | null } {
  const startedAt = times?.startedAt ?? null;
  if (startedAt === null) return { elapsed: null, started: null };
  return {
    elapsed: formatElapsed((times?.endedAt ?? now) - startedAt),
    started: formatClock(startedAt),
  };
}
