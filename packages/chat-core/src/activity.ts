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
  const { doing } = state;
  if (doing) {
    const last = lastMessage(state.entries);
    const ended = last?.kind === "thought" ? (last.times?.endedAt ?? null) : null;
    const earlier = ended !== null && ended <= doing.startedAt;
    const drawn = last?.kind === "thought" && isReadable(last) && !earlier;
    return doing.type === "thinking" && drawn ? null : doing;
  }
  // An agent of ACP v1 says that it waits by its ask alone.
  if (openAsks(state).some((ask) => askSession(ask, state) === state.sessionId)) return null;
  return runsInForeground(state) ? null : { type: "working", startedAt: state.movedAt };
}
