import type { BackgroundState } from "@adroit-app/chat-core";
import type { IconName } from "./icons.ts";

/** How many of its latest steps a running subagent shows under its row. */
const LATEST_STEPS = 3;

/**
 * The steps under a subagent's row, and how many earlier ones the row only
 * counts: while it runs, its latest few, or every one once they are all
 * opened; once it is done none, its sheet holding them and its report.
 */
export function stepsShown<T>(
  steps: readonly T[],
  at: { running: boolean; all: boolean },
): { shown: T[]; earlier: number } {
  if (!at.running) return { shown: [], earlier: 0 };
  if (at.all) return { shown: [...steps], earlier: 0 };
  const shown = steps.slice(-LATEST_STEPS);
  return { shown, earlier: steps.length - shown.length };
}

/** The line that counts the steps above the ones shown, and opens them. */
export function earlierSteps(n: number): string {
  return `${n} earlier ${n === 1 ? "step" : "steps"}`;
}

/**
 * How a subagent stands, from whether its session works (`null` before its
 * session is known), the status of the tool call that started it, how its
 * last turn went, and whether the connection closed on it.
 */
export function subagentState(at: {
  working: boolean | null;
  starter: string | null;
  outcome: string | null;
  cutOff: boolean;
}): BackgroundState {
  const running = at.working ?? (at.starter === "pending" || at.starter === "in_progress");
  if (running) return "running";
  if (at.cutOff || (at.working === null && at.starter === "cancelled")) return "ended";
  return at.starter === "failed" || at.outcome === "failed" ? "failed" : "done";
}

/** The word a sheet, or a line of the background list, says of how its work stands. */
export function standing(state: BackgroundState): string {
  return { running: "Running", done: "Finished", failed: "Failed", ended: "Cut off" }[state];
}

/** The mark of how work stands. */
export function standingIcon(state: BackgroundState): IconName {
  const icons = { running: "loader", done: "check", failed: "x", ended: "ban" } as const;
  return icons[state];
}
