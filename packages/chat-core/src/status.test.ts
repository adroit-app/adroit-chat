import { describe, expect, test } from "vitest";
import {
  type AskEntry,
  type ChatState,
  type CompactionEntry,
  initialState,
  type Subagent,
  type Transcript,
  type TurnEntry,
} from "./state.ts";
import { backgroundLines } from "./background.ts";
import { sessionStatus, turnStatus, turnUsage } from "./status.ts";

const turn = (over: Partial<TurnEntry>): TurnEntry => ({
  kind: "turn",
  id: "t1",
  outcome: "ended",
  stopReason: "end_turn",
  usage: null,
  error: null,
  thinkingTokens: null,
  ...over,
});

const transcript = (activity: string, ...turns: TurnEntry[]): Transcript => ({
  entries: turns,
  terminals: {},
  activity,
});

const usage = { inputTokens: 9100, outputTokens: 420, totalTokens: 9520 };

describe("how the session's work stands", () => {
  test("is working while the agent reports it running", () => {
    expect(turnStatus(transcript("running", turn({ outcome: "running" })))).toEqual({
      kind: "working",
    });
  });

  test("is waiting while the agent waits on the user", () => {
    expect(turnStatus(transcript("requires_action", turn({ outcome: "running" })))).toEqual({
      kind: "waiting",
    });
  });

  test("is failed, with why, when the last turn failed", () => {
    const error = {
      summary: "Internal error",
      code: -32603,
      message: "Internal error",
      data: null,
    };
    expect(turnStatus(transcript("idle", turn({ outcome: "failed", error })))).toEqual({
      kind: "failed",
      error,
    });
  });

  test("is interrupted when the last turn was cancelled", () => {
    expect(turnStatus(transcript("idle", turn({ outcome: "cancelled" })))).toEqual({
      kind: "interrupted",
    });
  });

  test("is stopped, with the agent's reason, when a turn ended short of its end", () => {
    expect(turnStatus(transcript("idle", turn({ stopReason: "max_tokens" })))).toEqual({
      kind: "stopped",
      reason: "max_tokens",
    });
  });

  test("is nothing to say when the last turn ended as it should, or none ran", () => {
    expect(turnStatus(transcript("idle", turn({})))).toBeNull();
    expect(turnStatus(transcript("idle", turn({ stopReason: null })))).toBeNull();
    expect(turnStatus(transcript("idle"))).toBeNull();
  });

  test("looks only at the latest turn", () => {
    expect(
      turnStatus(transcript("idle", turn({ outcome: "cancelled" }), turn({ id: "t2" }))),
    ).toBeNull();
  });
});

describe("the tokens the last turn took", () => {
  test("are its usage once it ended", () => {
    expect(turnUsage(transcript("idle", turn({ usage })))).toEqual(usage);
  });

  test("are none while it runs, or when it did not end", () => {
    expect(turnUsage(transcript("running", turn({ outcome: "running", usage })))).toBeNull();
    expect(turnUsage(transcript("idle", turn({ outcome: "cancelled", usage })))).toBeNull();
    expect(turnUsage(transcript("idle", turn({})))).toBeNull();
    expect(turnUsage(transcript("idle"))).toBeNull();
  });
});

describe("what the session is doing, for its head", () => {
  const timed = (startedAt: number | null, endedAt: number | null) => ({
    times: { startedAt, endedAt, agent: false },
  });
  const ask = (id: string, at: number | undefined, answered = false): AskEntry => ({
    kind: "ask",
    id,
    ask: {
      type: "elicitation",
      request: {
        sessionId: "s1",
        mode: "form",
        message: "?",
        requestedSchema: { type: "object", properties: {} },
      },
    },
    answer: answered ? { type: "withdrawn" } : null,
    ...(at !== undefined ? { at } : {}),
  });
  const compaction = (status: string | null, startedAt: number): CompactionEntry => ({
    kind: "compaction",
    id: "c1",
    status,
    summary: [],
    error: null,
    ...timed(startedAt, null),
  });
  const state = (over: Partial<ChatState>): ChatState => ({ ...initialState("s1"), ...over });

  test("is working, since the turn started, while the agent works", () => {
    const working = state({
      activity: "running",
      entries: [turn({ outcome: "running", ...timed(1_000, null) })],
    });

    expect(sessionStatus(working)).toEqual({ phase: "working", since: 1_000, background: 0 });
  });

  test("needs you, since the first ask still open, while the agent waits on an answer", () => {
    const waiting = state({
      activity: "requires_action",
      entries: [
        turn({ outcome: "running", ...timed(1_000, null) }),
        ask("a0", 1_500, true),
        ask("a1", 2_000),
        ask("a2", 3_000),
      ],
    });

    expect(sessionStatus(waiting)).toMatchObject({ phase: "needs-you", since: 2_000 });
  });

  test("needs you, since a time not known, when the agent waits with no ask here", () => {
    const waiting = state({
      activity: "requires_action",
      entries: [turn({ outcome: "running", ...timed(1_000, null) })],
    });

    expect(sessionStatus(waiting)).toMatchObject({ phase: "needs-you", since: null });
  });

  test("is compacting, since the compaction started, while one runs in the turn", () => {
    const compacting = state({
      activity: "running",
      entries: [
        turn({ outcome: "running", ...timed(1_000, null) }),
        compaction("in_progress", 4_000),
      ],
    });

    expect(sessionStatus(compacting)).toMatchObject({ phase: "compacting", since: 4_000 });
  });

  test("is working once the compaction in the turn is done", () => {
    const working = state({
      activity: "running",
      entries: [
        turn({ outcome: "running", ...timed(1_000, null) }),
        compaction("completed", 4_000),
      ],
    });

    expect(sessionStatus(working)).toMatchObject({ phase: "working", since: 1_000 });
  });

  test("is the user's turn, since the last turn ended, while nothing runs", () => {
    const idle = state({ entries: [turn({ ...timed(1_000, 9_000) })] });

    expect(sessionStatus(idle)).toEqual({ phase: "your-turn", since: 9_000, background: 0 });
  });

  test("tells no since-when that is not known", () => {
    expect(sessionStatus(state({}))).toMatchObject({ phase: "your-turn", since: null });
    expect(
      sessionStatus(state({ activity: "running", entries: [turn({ outcome: "running" })] })),
    ).toMatchObject({ phase: "working", since: null });
  });

  test("counts the background work the agent lists", () => {
    const listed = state({
      background: [
        { type: "terminal", terminalId: "x1" },
        { type: "subagent", sessionId: "child" },
      ],
    });

    expect(sessionStatus(listed).background).toBe(2);
  });

  test("counts as many as the background list shows running", () => {
    const listed = state({
      background: [
        { type: "subagent", sessionId: "child" },
        { type: "_acp-adapter/unreported-work" },
      ],
    });

    expect(sessionStatus(listed).background).toBe(
      backgroundLines(listed, 0).filter((l) => l.state === "running").length,
    );
  });

  test("counts the subagents still working after the turn, when the agent lists no background", () => {
    const child = (sessionId: string, activity: string): Subagent => ({
      sessionId,
      title: null,
      description: null,
      activity,
      entries: [],
      terminals: {},
    });
    const subagents = { a: child("a", "running"), b: child("b", "idle"), c: child("c", "running") };

    expect(sessionStatus(state({ subagents })).background).toBe(2);
    expect(sessionStatus(state({ activity: "running", subagents })).background).toBe(0);
  });
});
