import type { Usage } from "./acp.ts";
import type { ChatError } from "./errors.ts";
import { openAsks } from "./asks.ts";
import { isWorking, lastTurn } from "./reduce.ts";
import type { ChatState, CompactionEntry, Entry, Transcript, TurnEntry } from "./state.ts";

/** How the session's foreground work stands, as far as there is something to say. */
export type TurnStatus =
  | { kind: "working" }
  | { kind: "waiting" }
  | { kind: "failed"; error: ChatError | null }
  | { kind: "interrupted" }
  /** The turn ended for a reason other than its end, as the agent gave it (`max_tokens`). */
  | { kind: "stopped"; reason: string };

/**
 * How the session's work stands: running, waiting on the user, or how the
 * latest turn ended when that was not its own end; none when there is
 * nothing to say.
 */
export function turnStatus(transcript: Transcript): TurnStatus | null {
  if (isWorking(transcript)) {
    return transcript.activity === "requires_action" ? { kind: "waiting" } : { kind: "working" };
  }
  const turn = lastTurn(transcript);
  if (turn?.outcome === "failed") return { kind: "failed", error: turn.error };
  if (turn?.outcome === "cancelled") return { kind: "interrupted" };
  if (turn?.stopReason && turn.stopReason !== "end_turn") {
    return { kind: "stopped", reason: turn.stopReason };
  }
  return null;
}

/** The tokens the latest turn took, once it has ended; none while it runs or when it did not end. */
export function turnUsage(transcript: Transcript): Usage | null {
  const turn = lastTurn(transcript);
  return turn?.outcome === "ended" ? turn.usage : null;
}

/**
 * What the session is doing, as its head marks it: the agent works, waits on
 * the user's answer, compacts its context, or waits for the next prompt.
 */
export type SessionPhase = "working" | "needs-you" | "compacting" | "your-turn";

export interface SessionStatus {
  phase: SessionPhase;
  /** Since when it has been so (ms since the epoch), to count from; none when not known. */
  since: number | null;
  /** How much work runs in the background. */
  background: number;
}

/** What the session is doing, since when, and how much runs behind it. */
export function sessionStatus(state: ChatState): SessionStatus {
  const background = backgroundCount(state);
  const turn = lastTurn(state);
  const asks = openAsks(state);
  if (asks.length > 0 || state.activity === "requires_action") {
    return { phase: "needs-you", since: asks[0]?.at ?? null, background };
  }
  if (!isWorking(state)) {
    return { phase: "your-turn", since: turn?.times?.endedAt ?? null, background };
  }
  const compaction = runningCompaction(state.entries, turn);
  if (compaction) {
    return { phase: "compacting", since: compaction.times?.startedAt ?? null, background };
  }
  return { phase: "working", since: turn?.times?.startedAt ?? null, background };
}

/** The compaction running in `turn`, if one does. */
function runningCompaction(
  entries: readonly Entry[],
  turn: TurnEntry | undefined,
): CompactionEntry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e === turn) return undefined;
    if (e?.kind !== "compaction") continue;
    const running = (e.status === null || e.status === "in_progress") && e.error === null;
    return running ? e : undefined;
  }
  return undefined;
}

/**
 * The background work the agent lists; without a list, as v1 has none, the
 * subagents still working once the foreground is not.
 */
function backgroundCount(state: ChatState): number {
  if (state.background) return state.background.length;
  if (isWorking(state)) return 0;
  return Object.values(state.subagents).filter(isWorking).length;
}
