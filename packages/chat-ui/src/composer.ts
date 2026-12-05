/** How a prompt sent from the composer is delivered. */
export type Delivery = "after" | "steer";

/** What the composer's empty text area says, by whether the agent works and what completes. */
export function placeholderOf(working: boolean, triggers: Array<string | RegExp>): string {
  if (working) return "Write on; the agent takes it in when it can";
  const files = triggers.some((t) => t === "@") ? ", @ for files" : "";
  return `Ask anything, / for commands${files}`;
}

/** The delivery the send key sends with: the one chosen, while there is a turn it can steer. */
export function deliveryOf(
  chosen: Delivery,
  input: { working: boolean; canSteer: boolean },
): Delivery {
  return chosen === "steer" && input.working && input.canSteer ? "steer" : "after";
}
