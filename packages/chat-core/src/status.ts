import type { Usage } from "./acp.ts";
import type { ChatError } from "./errors.ts";
import { isWorking, lastTurn } from "./reduce.ts";
import type { Transcript } from "./state.ts";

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
