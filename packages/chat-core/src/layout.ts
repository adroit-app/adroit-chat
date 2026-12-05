import type { ContentOf, ToolKind } from "./acp.ts";
import type { Entry, ToolEntry } from "./state.ts";

/** One line of the transcript as drawn. */
export type Row =
  | { type: "entry"; index: number }
  /** A call of the agent's own machinery, told in one quiet line. */
  | { type: "quiet"; index: number }
  /** A subagent's card, at the call that started it or where it was announced. */
  | { type: "subagent"; index: number; sessionId: string }
  /** Finished calls in a row, read as one line: what kinds they were and the last one's title. */
  | {
      type: "fold";
      head: number;
      indices: number[];
      kinds: ToolKind[];
      last: string;
      open: boolean;
    };

/** How many finished calls in a row it takes to fold them. */
export const FOLD_AT = 3;

/** Kinds that are the agent's own machinery rather than work on the user's behalf. */
const QUIET_KINDS: readonly ToolKind[] = ["think", "switch_mode"];

export function isQuiet(tool: ToolEntry): boolean {
  return QUIET_KINDS.includes(tool.toolKind);
}

/** The subagent session a call started, when it says it started one. */
export function startedSubagent(tool: ToolEntry): string | null {
  for (const c of tool.content)
    if (c.type === "session") return (c as ContentOf<"session">).sessionId;
  return null;
}

function foldable(entry: Entry | undefined): entry is ToolEntry {
  return entry?.kind === "tool" && entry.status === "completed" && startedSubagent(entry) === null;
}

function quiet(entry: Entry | undefined): boolean {
  return entry?.kind === "tool" && isQuiet(entry);
}

/** How `entries` are drawn, with the folds that start at `opened` opened. */
export function layOut(entries: readonly Entry[], opened: ReadonlySet<number>): Row[] {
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
  let at = 0;
  while (at < entries.length) {
    const entry = entries[at];
    if (entry?.kind === "subagent" && started.has(entry.id)) {
      at++;
      continue;
    }
    if (foldable(entry) && !isQuiet(entry)) {
      let end = at;
      while (end < entries.length && (foldable(entries[end]) || quiet(entries[end]))) end++;
      // A quiet call after the run's last real one is left out of it.
      while (end > at && quiet(entries[end - 1])) end--;
      const run = entries.slice(at, end) as ToolEntry[];
      const work = run.filter((t) => !isQuiet(t));
      if (work.length >= FOLD_AT) {
        const indices = run.map((_, k) => at + k);
        const kinds = [...new Set(work.map((t) => t.toolKind))];
        const open = opened.has(at);
        rows.push({
          type: "fold",
          head: at,
          indices,
          kinds,
          last: (work[work.length - 1] as ToolEntry).title,
          open,
        });
        if (open) rows.push(...indices.map(single));
        at = end;
        continue;
      }
    }
    rows.push(single(at));
    at++;
  }
  return rows;
}
