import { formatClock, formatElapsed, type Instant, type TurnSummary } from "@adroit-app/chat-core";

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
