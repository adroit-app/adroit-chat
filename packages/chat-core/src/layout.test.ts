import type { ToolCallStatus, ToolKind } from "./acp.ts";
import { describe, expect, test } from "vitest";
import { layOut } from "./layout.ts";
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

describe("folds", () => {
  test("finished tool calls in a row fold into one line telling the last", () => {
    const entries = [say("m"), tool("a", "read"), tool("b", "search"), tool("c", "read")];

    expect(layOut(entries, new Set())).toEqual([
      { type: "entry", index: 0 },
      {
        type: "fold",
        head: 1,
        indices: [1, 2, 3],
        kinds: ["read", "search"],
        last: "read c",
        open: false,
      },
    ]);
  });

  test("an opened fold shows its line and every call", () => {
    const entries = [tool("a", "read"), tool("b", "read"), tool("c", "read")];

    expect(layOut(entries, new Set([0]))).toEqual([
      { type: "fold", head: 0, indices: [0, 1, 2], kinds: ["read"], last: "read c", open: true },
      { type: "entry", index: 0 },
      { type: "entry", index: 1 },
      { type: "entry", index: 2 },
    ]);
  });

  test("a couple of calls stay as they are", () => {
    const entries = [tool("a", "read"), tool("b", "read")];

    expect(layOut(entries, new Set())).toEqual([
      { type: "entry", index: 0 },
      { type: "entry", index: 1 },
    ]);
  });

  test("a running or failed call is never folded away", () => {
    const entries = [
      tool("a", "read"),
      tool("b", "read"),
      tool("c", "execute", "failed"),
      tool("d", "read"),
      tool("e", "read"),
      tool("f", "read", "in_progress"),
    ];

    expect(layOut(entries, new Set()).map((r) => r.type)).toEqual([
      "entry",
      "entry",
      "entry",
      "entry",
      "entry",
      "entry",
    ]);
  });
});

describe("quiet calls", () => {
  test("the agent's own machinery reads as one quiet line", () => {
    const entries = [tool("a", "think"), tool("b", "switch_mode")];

    expect(layOut(entries, new Set())).toEqual([
      { type: "quiet", index: 0 },
      { type: "quiet", index: 1 },
    ]);
  });

  test("a quiet call does not break a fold", () => {
    const entries = [tool("a", "read"), tool("b", "think"), tool("c", "read"), tool("d", "read")];

    expect(layOut(entries, new Set())).toEqual([
      {
        type: "fold",
        head: 0,
        indices: [0, 1, 2, 3],
        kinds: ["read"],
        last: "read d",
        open: false,
      },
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

    expect(layOut(entries, new Set())).toEqual([
      { type: "subagent", index: 0, sessionId: "child" },
      { type: "entry", index: 1 },
    ]);
  });

  test("a subagent no call started is drawn where it was announced", () => {
    const entries: Entry[] = [{ kind: "subagent", id: "child" }];

    expect(layOut(entries, new Set())).toEqual([
      { type: "subagent", index: 0, sessionId: "child" },
    ]);
  });
});
