import { formatClock, type Instant } from "@adroit-app/chat-core";

/** The time a prompt shows at its corner; none when it was not timed, as in a replay. */
export function promptClock(at: Instant | undefined): string | null {
  return at ? formatClock(at.time) : null;
}
