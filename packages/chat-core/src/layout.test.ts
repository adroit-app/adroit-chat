import type { ToolCallStatus, ToolKind } from "./acp.ts";
import { describe, expect, test } from "vitest";
import { compacted, layOut } from "./layout.ts";
import type { Entry, ToolEntry } from "./state.ts";

function tool(id: string, toolKind: ToolKind, status: ToolCallStatus = "completed"): ToolEntry {
  return {
    kind: "tool",
    id,
    title: `${toolKind} ${id}`,
    name: null,
    toolKind,
    status,
    content: [],
    locations: [],
    rawInput: undefined,
    rawOutput: undefined,
  };
}

const say = (id: string): Entry => ({
  kind: "agent",
  id,
  content: [{ type: "text", text: id }],
});

describe("tool calls", () => {
  test("every call is a row of its own, however many come in a row", () => {
    const entries = [tool("a", "read"), tool("b", "read"), tool("c", "search"), tool("d", "read")];

    expect(layOut(entries)).toEqual([
      { type: "entry", index: 0 },
      { type: "entry", index: 1 },
      { type: "entry", index: 2 },
      { type: "entry", index: 3 },
    ]);
  });

  test("appending calls never lays out the rows before them again", () => {
    const calls: Entry[] = [];
    const drawn: string[] = [];
    for (const [n, kind] of (
      ["read", "read", "think", "read", "execute", "read"] as const
    ).entries()) {
      const before = layOut(calls).map((r) => JSON.stringify(r));
      calls.push(tool(String(n), kind, n % 2 ? "completed" : "in_progress"));
      const after = layOut(calls).map((r) => JSON.stringify(r));
      expect(after.slice(0, before.length)).toEqual(before);
      drawn.splice(0, drawn.length, ...after);
    }
    expect(drawn).toHaveLength(6);
  });

  test("a call finishing does not change its row", () => {
    const running = [tool("a", "read", "in_progress"), tool("b", "read"), tool("c", "read")];
    const done = running.map((t) => ({ ...t, status: "completed" as const }));

    expect(layOut(done)).toEqual(layOut(running));
  });
});

describe("quiet calls", () => {
  test("the agent's own machinery reads as one quiet line", () => {
    const entries = [tool("a", "think"), tool("b", "switch_mode")];

    expect(layOut(entries)).toEqual([
      { type: "quiet", index: 0 },
      { type: "quiet", index: 1 },
    ]);
  });
});

describe("subagents", () => {
  test("a call that started a subagent is drawn as the subagent, where the call was", () => {
    const starter: ToolEntry = {
      ...tool("t", "other"),
      content: [{ type: "session", sessionId: "child" }],
    };
    const entries: Entry[] = [starter, say("m"), { kind: "subagent", id: "child" }];

    expect(layOut(entries)).toEqual([
      { type: "subagent", index: 0, sessionId: "child" },
      { type: "entry", index: 1 },
    ]);
  });

  test("a subagent no call started is drawn where it was announced", () => {
    const entries: Entry[] = [{ kind: "subagent", id: "child" }];

    expect(layOut(entries)).toEqual([{ type: "subagent", index: 0, sessionId: "child" }]);
  });
});

describe("what each compaction folds", () => {
  const ask = (id: string): Entry => ({ kind: "user", id, content: [{ type: "text", text: id }] });
  const compaction = (id: string, status: string | null): Entry => ({
    kind: "compaction",
    id,
    status,
    summary: [],
    error: null,
  });

  test("is what came since the compaction before it, with the prompts it holds", () => {
    const entries = [
      ask("p1"),
      say("a1"),
      compaction("c1", "completed"),
      ask("p2"),
      say("a2"),
      ask("p3"),
      compaction("c2", "completed"),
      ask("p4"),
    ];

    expect(compacted(entries)).toEqual([
      { compactionId: "c1", start: 0, end: 2, prompts: 1 },
      { compactionId: "c2", start: 3, end: 6, prompts: 2 },
    ]);
  });

  test("a compaction still running or failed folds nothing, and the next one folds across it", () => {
    const entries = [
      ask("p1"),
      compaction("c1", "in_progress"),
      ask("p2"),
      compaction("c2", "failed"),
      ask("p3"),
      compaction("c3", "completed"),
      ask("p4"),
      compaction("c4", "in_progress"),
    ];

    expect(compacted(entries)).toEqual([{ compactionId: "c3", start: 0, end: 5, prompts: 3 }]);
  });

  test("a compaction with nothing since the one before it folds nothing", () => {
    const entries = [compaction("c1", "completed"), compaction("c2", "completed"), ask("p1")];

    expect(compacted(entries)).toEqual([]);
    expect(compacted([ask("p1"), say("a1")])).toEqual([]);
  });
});
