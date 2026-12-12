/** How many of its latest steps a running subagent shows under its row. */
const LATEST_STEPS = 3;

/**
 * The steps under a subagent's row, and how many earlier ones the row only
 * counts: every step once they are all opened; while it runs its latest
 * few; once it is done none, its report standing in their place.
 */
export function stepsShown<T>(
  steps: readonly T[],
  at: { running: boolean; all: boolean },
): { shown: T[]; earlier: number } {
  if (at.all) return { shown: [...steps], earlier: 0 };
  if (!at.running) return { shown: [], earlier: 0 };
  const shown = steps.slice(-LATEST_STEPS);
  return { shown, earlier: steps.length - shown.length };
}

/** The line that counts the steps above the ones shown, and opens them. */
export function earlierSteps(n: number): string {
  return `${n} earlier ${n === 1 ? "step" : "steps"}`;
}
