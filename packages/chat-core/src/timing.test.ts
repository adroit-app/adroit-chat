import { describe, expect, test } from "vitest";
import type { SessionUpdate } from "./acp.ts";
import { type ChatEvent, reduce } from "./reduce.ts";
import { type ChatState, initialState, type ToolEntry } from "./state.ts";
import { formatDuration, toolDetail, toolDuration } from "./timing.ts";

function at(ms: number, update: Record<string, unknown>): ChatEvent {
  return {
    type: "update",
    notification: { sessionId: "s1", update: update as SessionUpdate },
    at: ms,
  };
}

function play(...events: ChatEvent[]): ChatState {
  return events.reduce(reduce, initialState("s1"));
}

const tool = (state: ChatState) => state.entries.find((e) => e.kind === "tool") as ToolEntry;

const call = (over: Record<string, unknown> = {}) => ({
  sessionUpdate: "tool_call_update",
  toolCallId: "t1",
  title: "Read a.ts",
  kind: "read",
  ...over,
});

describe("formatDuration", () => {
  test("is compact at every scale", () => {
    expect(formatDuration(400)).toBe("0.4s");
    expect(formatDuration(9_940)).toBe("9.9s");
    expect(formatDuration(12_300)).toBe("12s");
    expect(formatDuration(65_000)).toBe("1m 05s");
    expect(formatDuration(3_725_000)).toBe("1h 02m");
  });
});

describe("toolDuration", () => {
  test("is what the agent says when it says when the call started and ended", () => {
    const state = play(
      at(0, call({ status: "in_progress", _meta: { acpAdapter: { startedAt: 1_000 } } })),
      at(
        9_000,
        call({ status: "completed", _meta: { acpAdapter: { startedAt: 1_000, endedAt: 3_500 } } }),
      ),
    );
    expect(toolDuration(tool(state), 99_999)).toBe(2_500);
  });

  test("runs on from the agent's start while the call runs", () => {
    const state = play(
      at(0, call({ status: "in_progress", _meta: { acpAdapter: { startedAt: 1_000 } } })),
    );
    expect(toolDuration(tool(state), 4_000)).toBe(3_000);
  });

  test("is measured here from first seen to finished when the agent says nothing", () => {
    const state = play(
      at(10_000, call({ status: "pending" })),
      at(10_400, call({ status: "completed" })),
    );
    expect(toolDuration(tool(state), 99_999)).toBe(400);
  });

  test("runs on from first seen while the call runs", () => {
    const state = play(at(10_000, call({ status: "in_progress" })));
    expect(toolDuration(tool(state), 11_500)).toBe(1_500);
  });

  test("is not known for a call first seen already finished, as in a replay", () => {
    const state = play(at(10_000, call({ status: "completed" })));
    expect(toolDuration(tool(state), 99_999)).toBeNull();
  });
});

describe("toolDetail", () => {
  const entry = (over: Partial<ToolEntry>): ToolEntry => ({
    kind: "tool",
    id: "t",
    title: "Review src/parser.ts",
    name: null,
    toolKind: "other",
    status: "completed",
    content: [],
    locations: [],
    rawInput: undefined,
    rawOutput: undefined,
    ...over,
  });

  test("a description that says what the title says is left out", () => {
    expect(toolDetail(entry({ rawInput: { description: "Review src/parser.ts" } }))).toBeNull();
    expect(toolDetail(entry({ rawInput: { description: "review src/parser.ts " } }))).toBeNull();
    expect(toolDetail(entry({ rawInput: { description: "parser.ts" } }))).toBeNull();
  });

  test("a description that adds to the title is kept, as text", () => {
    expect(
      toolDetail(
        entry({
          title: "`npm test`",
          rawInput: { command: "npm test", description: "Run the tests" },
        }),
      ),
    ).toEqual({ text: "Run the tests", code: false });
  });

  test("without a description, the call's line is kept, as code, when the title lacks it", () => {
    expect(toolDetail(entry({ title: "List files", rawInput: { command: "ls -la" } }))).toEqual({
      text: "ls -la",
      code: true,
    });
  });
});
