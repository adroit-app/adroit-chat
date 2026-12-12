/** How a prompt sent from the composer is delivered. */
export type Delivery = "after" | "steer";

/**
 * What the composer's empty text area says, by whether the agent works and
 * what completes, then the key that sends, when there is one.
 */
export function placeholderOf(
  working: boolean,
  triggers: Array<string | RegExp>,
  sendChord: string | null,
): string {
  const files = triggers.some((t) => t === "@") ? ", @ for files" : "";
  const what = working
    ? "Write on; the agent takes it in when it can"
    : `Ask anything, / for commands${files}`;
  return sendChord ? `${what} · ${sendChord} sends` : what;
}

/** The delivery the send key sends with: the one chosen, while there is a turn it can steer. */
export function deliveryOf(
  chosen: Delivery,
  input: { working: boolean; canSteer: boolean },
): Delivery {
  return chosen === "steer" && input.working && input.canSteer ? "steer" : "after";
}

/**
 * What an empty completion list says: still looking; for the agent's `/`
 * commands, whether it sent none at all or none match; otherwise no matches.
 */
export function emptyCompletionText(state: {
  loading: boolean;
  commands: boolean;
  reported: boolean;
}): string {
  if (state.loading) return "Looking…";
  if (!state.commands) return "No matches";
  return state.reported ? "No matching commands" : "No commands from the agent yet";
}

/** How many items a page key moves a completion list by. */
const PAGE = 8;

/**
 * Where a key moves the selection in a completion list of `count` items:
 * the arrows and Ctrl+N and Ctrl+P go round, a page stops at the ends, Home
 * and End go to them. Null for a key that does not move it.
 */
export function movedSelection(
  selected: number,
  count: number,
  e: { key: string; ctrlKey: boolean },
): number | null {
  if (count === 0) return null;
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) return (selected + 1) % count;
  if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) return (selected + count - 1) % count;
  if (e.key === "PageDown") return Math.min(count - 1, selected + PAGE);
  if (e.key === "PageUp") return Math.max(0, selected - PAGE);
  if (e.key === "Home") return 0;
  if (e.key === "End") return count - 1;
  return null;
}
