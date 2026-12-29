import type { ContentOf, ToolKind } from "./acp.ts";
import { isPeerRow, promptBlocks } from "./peer.ts";
import { isProgress } from "./progress.ts";
import type { Entry, MessageEntry, ToolEntry } from "./state.ts";

/** One line of the transcript as drawn. */
export type Row =
  | { type: "entry"; index: number }
  /** A call of the agent's own machinery, told in one quiet line. */
  | { type: "quiet"; index: number }
  /** A subagent's card, at the call that started it or where it was announced. */
  | { type: "subagent"; index: number; sessionId: string };

/** Kinds that are the agent's own machinery rather than work on the user's behalf. */
const QUIET_KINDS: readonly ToolKind[] = ["think", "switch_mode"];

export function isQuiet(tool: ToolEntry): boolean {
  // A call that asks the user questions is no machinery: its row tells them and their answers.
  const asks = Array.isArray(
    (tool.rawInput as { questions?: unknown } | null | undefined)?.questions,
  );
  return QUIET_KINDS.includes(tool.toolKind) && !asks && !isProgress(tool) && !isPeerRow(tool);
}

/** The subagent session a call started, when it says it started one. */
export function startedSubagent(tool: ToolEntry): string | null {
  for (const c of tool.content)
    if (c.type === "session") return (c as ContentOf<"session">).sessionId;
  return null;
}

/**
 * How `entries` are drawn: each in a row of its own, so a row, once drawn,
 * keeps its place and its kind whatever comes after it.
 */
export function layOut(entries: readonly Entry[]): Row[] {
  const started = new Set<string>();
  for (const e of entries) {
    if (e.kind === "tool") {
      const s = startedSubagent(e);
      if (s) started.add(s);
    }
  }
  const rows: Row[] = [];
  const single = (index: number): Row => {
    const e = entries[index] as Entry;
    if (e.kind === "tool") {
      const s = startedSubagent(e);
      if (s) return { type: "subagent", index, sessionId: s };
      if (isQuiet(e)) return { type: "quiet", index };
    }
    if (e.kind === "subagent") return { type: "subagent", index, sessionId: e.id };
    return { type: "entry", index };
  };
  entries.forEach((entry, at) => {
    if (entry.kind === "subagent" && started.has(entry.id)) return;
    rows.push(single(at));
  });
  return rows;
}

/**
 * What a finished compaction folds: what came since the one before it,
 * drawn folded, since the agent works from its summary now.
 */
export interface Compacted {
  /** The compaction it ends at. */
  compactionId: string;
  /** The index of its first entry. */
  start: number;
  /** The index of the compaction: the entries from `start` up to it are folded. */
  end: number;
  /** How many prompts the user sent in it. */
  prompts: number;
}

/**
 * What each finished compaction folds, in order. One still running, or
 * that failed, folds nothing, and the next to finish folds what it would have.
 */
export function compacted(entries: readonly Entry[]): Compacted[] {
  const folds: Compacted[] = [];
  let start = 0;
  entries.forEach((entry, end) => {
    if (entry.kind !== "compaction" || entry.status !== "completed") return;
    if (end > start) {
      const prompts = entries.slice(start, end).filter((e) => promptBlocks(e) !== null).length;
      folds.push({ compactionId: entry.id, start, end, prompts });
    }
    start = end + 1;
  });
  return folds;
}

/** The message the agent is writing while it works, if its last line is one; none once anything of the agent's or the user's, or another turn, came after. */
export function lastMessage(entries: readonly Entry[]): MessageEntry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e?.kind === "agent" || e?.kind === "thought") return e;
    switch (e?.kind) {
      case "turn":
      case "user":
      case "subagent":
      case "compaction":
        return undefined;
      case "tool":
        if (!isProgress(e)) return undefined;
    }
  }
  return undefined;
}
