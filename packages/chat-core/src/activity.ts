import { askSession, openAsks } from "./asks.ts";
import type { Activity } from "./connection.ts";
import { lastMessage } from "./layout.ts";
import { isReadable, isWorking, runsInForeground } from "./reduce.ts";
import type { ChatState } from "./state.ts";

/** What the agent is doing: what it told, or only that it works, since the conversation last moved. */
export type CurrentActivity = Activity | { type: "working"; startedAt: number | null };

/**
 * What the agent is doing that no row of the conversation shows by moving;
 * none while one does, while the agent waits on the user, or while it does
 * not work. What the agent told comes before a tool under way, since it may
 * write the next call's input beside it.
 */
export function currentActivity(state: ChatState): CurrentActivity | null {
  if (state.awaiting === null && !isWorking(state)) return null;
  if (state.activity === "requires_action") return null;
  if (state.doing) return isDrawn(state.doing, state) ? null : state.doing;
  // An agent of ACP v1 says that it waits by its ask alone.
  if (openAsks(state).some((ask) => askSession(ask, state) === state.sessionId)) return null;
  return runsInForeground(state) ? null : { type: "working", startedAt: state.movedAt };
}

/**
 * What the agent told it was doing until just now, and since when that is
 * over, while nothing has come after it: the next thing is often told apart
 * from the end of the last, and a view that shows nothing between blinks.
 */
export function heldActivity(state: ChatState): { activity: Activity; at: number } | null {
  const { done } = state;
  if (!done || state.activity === "requires_action") return null;
  return isDrawn(done.activity, state) ? null : done;
}

/** Whether the agent's thinking is shown by its own text. */
function isDrawn(doing: Activity, state: ChatState): boolean {
  if (doing.type !== "thinking") return false;
  const last = lastMessage(state.entries);
  if (last?.kind !== "thought" || !isReadable(last)) return false;
  const ended = last.times?.endedAt ?? null;
  return ended === null || ended > doing.startedAt;
}
