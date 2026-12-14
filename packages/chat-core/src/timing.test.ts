import { describe, expect, test } from "vitest";
import type { SessionUpdate } from "./acp.ts";
import { type ChatEvent, reduce } from "./reduce.ts";
import { type ChatState, type Entry, initialState, type ToolEntry } from "./state.ts";
import {
  formatClock,
  formatDuration,
  formatElapsed,
  toolDetail,
  toolDuration,
  turnSummary,
} from "./timing.ts";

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

describe("formatElapsed", () => {
  test.each([
    [0, "0s"],
    [6_900, "6s"],
    [12_300, "12s"],
    [59_999, "59s"],
    [65_000, "1m 05s"],
    [362_000, "6m 02s"],
    [3_725_000, "1h 02m"],
    [-500, "0s"],
  ])("%i ms reads %s, counted in whole seconds", (ms, text) => {
    expect(formatElapsed(ms)).toBe(text);
  });
});

describe("formatClock", () => {
  test.each([
    [new Date(2026, 11, 12, 15, 26, 59).getTime(), "15:26"],
    [new Date(2026, 11, 12, 9, 5).getTime(), "09:05"],
    [new Date(2026, 11, 12, 0, 0).getTime(), "00:00"],
  ])("%i reads %s, in local time on a 24-hour clock", (ms, text) => {
    expect(formatClock(ms)).toBe(text);
  });
});

describe("turnSummary", () => {
  const turn = (id: string, times?: { startedAt: number | null; endedAt: number | null }) =>
    ({
      kind: "turn",
      id,
      outcome: times?.endedAt != null ? "ended" : "running",
      stopReason: null,
      usage: null,
      error: null,
      thinkingTokens: null,
      ...(times ? { times: { ...times, agent: true } } : {}),
    }) satisfies Entry;
  const toolCall = (id: string, toolKind: ToolEntry["toolKind"] = "read"): ToolEntry => ({
    kind: "tool",
    id,
    title: id,
    name: null,
    toolKind,
    status: "completed",
    content: [],
    locations: [],
    rawInput: undefined,
    rawOutput: undefined,
  });

  test("says how long the turn took, how many tools it ran and when it ended", () => {
    const first = turn("t1", { startedAt: 1_000, endedAt: 363_000 });
    const entries: Entry[] = [
      first,
      toolCall("a"),
      toolCall("b"),
      turn("t2", { startedAt: 400_000, endedAt: null }),
      toolCall("c"),
    ];

    expect(turnSummary(entries, first)).toEqual({ took: 362_000, tools: 2, endedAt: 363_000 });
  });

  test("leaves out the agent's own machinery from the tools it counts", () => {
    const only = turn("t1", { startedAt: 0, endedAt: 1 });

    expect(turnSummary([only, toolCall("a"), toolCall("think", "think")], only).tools).toBe(1);
  });

  test("tells no length while the turn runs, or when either end is not known", () => {
    const running = turn("t1", { startedAt: 1_000, endedAt: null });
    const endOnly = turn("t2", { startedAt: null, endedAt: 9_000 });
    const untimed = turn("t3");

    expect(turnSummary([running], running)).toEqual({ took: null, tools: 0, endedAt: null });
    expect(turnSummary([endOnly], endOnly)).toEqual({ took: null, tools: 0, endedAt: 9_000 });
    expect(turnSummary([untimed], untimed)).toEqual({ took: null, tools: 0, endedAt: null });
  });

  test("told where the turn is, reads only its own entries and the next turn", () => {
    const second = turn("t2", { startedAt: 400_000, endedAt: 500_000 });
    const entries: Entry[] = [
      turn("t1", { startedAt: 1_000, endedAt: 363_000 }),
      toolCall("a"),
      toolCall("b"),
      second,
      toolCall("c"),
      turn("t3", { startedAt: 600_000, endedAt: null }),
      toolCall("d"),
    ];
    const read: number[] = [];
    const watched = new Proxy(entries, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) read.push(Number(key));
        return Reflect.get(target, key, receiver);
      },
    });

    expect(turnSummary(watched, second, 3)).toEqual(turnSummary(entries, second));
    expect(read).toEqual([4, 5]);
  });
});
