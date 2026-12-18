import type { UpdateSessionNotification } from "./acp.ts";
import { type ChatEvent, lastTurn, reduce } from "./reduce.ts";
import { type ChatState, initialState, type Transcript } from "./state.ts";

/**
 * The state of session `sessionId` told `pages` of its earlier history, the
 * latest first, before `told`: each folded as if told first, the oldest
 * first, so that what continues across a page's end continues where it
 * began. The ids each page hands out are its own, and `told` hands out
 * those it handed out without them, so nothing told already changes its id.
 */
export function toldAfter(
  sessionId: string,
  pages: readonly (readonly UpdateSessionNotification[])[],
  told: readonly ChatEvent[],
): ChatState {
  let state = initialState(sessionId);
  for (let page = pages.length; page > 0; page--) {
    const updates = (pages[page - 1] ?? []).map(
      (notification): ChatEvent => ({ type: "update", notification }),
    );
    state = folded({ ...state, ids: `h${page}.`, serial: 0 }, updates);
  }
  return folded({ ...state, ids: initialState(sessionId).ids, serial: 0 }, told);
}

/**
 * `state` after `events`. A turn still running when they begin, which they
 * go on with, takes the id they would have opened it with, told alone, since
 * that is the id it was shown with.
 */
function folded(state: ChatState, events: readonly ChatEvent[]): ChatState {
  const transcripts: [string, Transcript][] = [
    [state.sessionId, state],
    ...Object.entries(state.subagents),
  ];
  const open = new Set(
    transcripts.filter(([, t]) => lastTurn(t)?.outcome === "running").map(([id]) => id),
  );
  let next = state;
  for (const event of events) {
    if (open.size > 0 && event.type === "update") {
      const { sessionId, update } = event.notification;
      if (update.sessionUpdate === "state_update" && open.delete(sessionId)) {
        const told = (update as { state: string }).state;
        if (told === "running" || told === "requires_action") {
          next = withTurnId(next, sessionId, `${next.ids}${next.serial}`);
        }
      }
    }
    next = reduce(next, event);
  }
  return next;
}

/** `state` with the last turn of `sessionId`'s transcript, the parent's or a subagent's, as `id`. */
function withTurnId(state: ChatState, sessionId: string, id: string): ChatState {
  const renamed = <T extends Transcript>(transcript: T): T => {
    const turn = lastTurn(transcript);
    return {
      ...transcript,
      entries: transcript.entries.map((e) => (e === turn ? { ...turn, id } : e)),
    };
  };
  if (sessionId === state.sessionId) return renamed(state);
  const subagent = state.subagents[sessionId];
  return subagent
    ? { ...state, subagents: { ...state.subagents, [sessionId]: renamed(subagent) } }
    : state;
}
