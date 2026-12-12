import { describe, expect, test } from "vitest";
import type { BackgroundWork, SessionUpdate } from "./acp.ts";
import { BACKGROUND_LINGER, backgroundEnd, backgroundLine, backgroundLines } from "./background.ts";
import { type ChatEvent, reduce } from "./reduce.ts";
import { type BackgroundEndEntry, type ChatState, initialState } from "./state.ts";

const SESSION = "s1";

function update(update: SessionUpdate, at?: number, sessionId = SESSION): ChatEvent {
  return {
    type: "update",
    notification: { sessionId, update },
    ...(at !== undefined ? { at } : {}),
  };
}

function play(...events: ChatEvent[]): ChatState {
  return events.reduce(reduce, initialState(SESSION));
}

const listed = (background: BackgroundWork[], at?: number): ChatEvent =>
  update({ sessionUpdate: "state_update", state: "idle", background } as SessionUpdate, at);

const subagent = (id: string): BackgroundWork => ({ type: "subagent", sessionId: id });
const terminal = (id: string): BackgroundWork => ({ type: "terminal", terminalId: id });

const running = (at?: number) => update({ sessionUpdate: "state_update", state: "running" }, at);

/** A subagent announced at `startedAt`, as acp-adapter times it, with its latest step. */
function announced(id: string, title: string, startedAt: number, step?: string): ChatEvent[] {
  return [
    update({
      sessionUpdate: "subagent_update",
      sessionId: id,
      title,
      description: `What ${title} was given`,
      state: { state: "running" },
      _meta: { acpAdapter: { startedAt } },
    } as SessionUpdate),
    ...(step
      ? [
          update({ sessionUpdate: "state_update", state: "running" }, undefined, id),
          update(
            { sessionUpdate: "tool_call_update", toolCallId: "c1", title: step, kind: "execute" },
            undefined,
            id,
          ),
        ]
      : []),
  ];
}

function ended(id: string, startedAt: number, endedAt: number): ChatEvent[] {
  return [
    update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }, undefined, id),
    update({
      sessionUpdate: "subagent_update",
      sessionId: id,
      state: { state: "idle" },
      _meta: { acpAdapter: { startedAt, endedAt } },
    } as SessionUpdate),
  ];
}

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

describe("a background shell's terminal", () => {
  test("is timed from when it is seen while the session works until it exits", () => {
    const state = play(
      running(1_000),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" }, 2_000),
      update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }, 3_000),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", exitStatus: {} }, 9_000),
    );

    expect(state.terminals.t1?.times).toEqual({ startedAt: 2_000, endedAt: 9_000, agent: false });
  });

  test("keeps how long it ran and how it ended as the agent tells them", () => {
    const state = play(
      update({
        sessionUpdate: "terminal_update",
        terminalId: "t1",
        exitStatus: { exitCode: 1 },
        _meta: { acpAdapter: { status: "failed", durationMs: 4_200 } },
      } as SessionUpdate),
    );

    expect(state.terminals.t1).toMatchObject({ durationMs: 4_200, ended: "failed" });
  });

  test("seen while nothing works is not timed", () => {
    const state = play(
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" }, 2_000),
    );

    expect(state.terminals.t1?.times).toBeUndefined();
  });
});

describe("work that leaves the background list", () => {
  test("is recorded in the transcript where it left, with when", () => {
    const state = play(
      listed([subagent("a"), terminal("t1")], 1_000),
      listed([terminal("t1")], 5_000),
    );

    expect(state.entries.filter((e) => e.kind === "background-end")).toEqual([
      expect.objectContaining({
        work: { type: "subagent", id: "a" },
        at: { time: 5_000, agent: false },
      }),
    ]);
  });

  test("is not recorded when the agent no longer accounts for its work", () => {
    const state = play(
      listed([subagent("a")], 1_000),
      update({ sessionUpdate: "state_update", state: "idle" }, 2_000),
    );

    expect(state.entries.some((e) => e.kind === "background-end")).toBe(false);
  });

  test("replayed, keeps no time of its own", () => {
    const state = play(
      listed([subagent("a")], 1_000),
      listed([], 2_000),
      update({ sessionUpdate: "replay_complete" } as SessionUpdate),
    );

    const end = state.entries.find((e) => e.kind === "background-end");
    expect(end).toBeDefined();
    expect(end?.at).toBeUndefined();
  });

  test("replayed, keeps no time of its own for how the run ended", () => {
    const state = play(
      running(1_000),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" }, 1_000),
      listed([terminal("t1")], 1_000),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", exitStatus: {} }, 3_000),
      listed([], 3_000),
      update({ sessionUpdate: "replay_complete" } as SessionUpdate),
    );

    const end = state.entries.find((e) => e.kind === "background-end");
    expect(end).toMatchObject({ result: { state: "done" } });
    expect(backgroundEnd(state, end as BackgroundEndEntry)?.elapsed).toBeNull();
  });
});

describe("backgroundLines", () => {
  test("lists each subagent and shell running, in the agent's order", () => {
    const state = play(
      ...announced("a", "Rust", 1_000, "`cargo test`"),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci-vm" }),
      update({
        sessionUpdate: "terminal_output_chunk",
        terminalId: "t1",
        data: base64("lint › ok\nvisual › 214 passed, 3 running\n\n"),
      }),
      listed([subagent("a"), terminal("t1")]),
    );

    expect(backgroundLines(state, 61_000)).toEqual([
      {
        type: "subagent",
        id: "a",
        name: "Rust",
        doing: "`cargo test`",
        state: "running",
        elapsed: 60_000,
      },
      {
        type: "terminal",
        id: "t1",
        name: "just ci-vm",
        doing: "visual › 214 passed, 3 running",
        state: "running",
        elapsed: null,
      },
    ]);
  });

  test("says what a subagent was given while it has taken no step", () => {
    const state = play(...announced("a", "Docs", 1_000), listed([subagent("a")]));

    expect(backgroundLines(state, 1_000)[0]).toMatchObject({ doing: "What Docs was given" });
  });

  test("leaves out work it cannot name", () => {
    const state = play(
      listed([
        { type: "tool_call", toolCallId: "c1" },
        { type: "_other", id: "x" } as BackgroundWork,
      ]),
    );

    expect(backgroundLines(state, 0)).toEqual([]);
  });

  test("keeps a finished line a moment after its work leaves the list, then drops it", () => {
    const state = play(
      ...announced("a", "chat-ui", 1_000),
      listed([subagent("a")], 2_000),
      ...ended("a", 1_000, 363_000),
      listed([], 363_000),
    );

    expect(backgroundLines(state, 363_000)).toEqual([
      { type: "subagent", id: "a", name: "chat-ui", doing: null, state: "done", elapsed: 362_000 },
    ]);
    expect(backgroundLines(state, 363_000 + BACKGROUND_LINGER)).toEqual([]);
  });

  test("puts finished lines after the running ones", () => {
    const state = play(
      ...announced("a", "A", 1_000),
      ...announced("b", "B", 1_000),
      listed([subagent("a"), subagent("b")], 2_000),
      ...ended("a", 1_000, 3_000),
      listed([subagent("b")], 3_000),
    );

    expect(backgroundLines(state, 3_000).map((l) => [l.id, l.state])).toEqual([
      ["b", "running"],
      ["a", "done"],
    ]);
  });

  test("a shell that exited badly is failed, and its time is the agent's", () => {
    const state = play(
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" }),
      listed([terminal("t1")], 1_000),
      update({
        sessionUpdate: "terminal_update",
        terminalId: "t1",
        exitStatus: { exitCode: 2 },
        _meta: { acpAdapter: { status: "failed", durationMs: 4_200 } },
      } as SessionUpdate),
      listed([], 5_000),
    );

    expect(backgroundLines(state, 5_000)).toEqual([
      { type: "terminal", id: "t1", name: "just ci", doing: null, state: "failed", elapsed: 4_200 },
    ]);
  });
});

describe("backgroundEnd", () => {
  const endOf = (state: ChatState) =>
    state.entries.find(
      (e): e is BackgroundEndEntry => e.kind === "background-end",
    ) as BackgroundEndEntry;

  test("tells a subagent's end by the agent's times", () => {
    const state = play(
      ...announced("a", "chat-ui", 1_000),
      listed([subagent("a")], 2_000),
      ...ended("a", 1_000, 363_000),
      listed([], 364_000),
    );

    expect(backgroundEnd(state, endOf(state))).toEqual({
      name: "chat-ui",
      state: "done",
      elapsed: 362_000,
      endedAt: 363_000,
    });
  });

  test("tells a shell's end by when it left the list, and how long the agent says it ran", () => {
    const state = play(
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" }),
      listed([terminal("t1")], 1_000),
      update({
        sessionUpdate: "terminal_update",
        terminalId: "t1",
        exitStatus: { exitCode: 0 },
        _meta: { acpAdapter: { status: "completed", durationMs: 4_200 } },
      } as SessionUpdate),
      listed([], 5_000),
    );

    expect(backgroundEnd(state, endOf(state))).toEqual({
      name: "just ci",
      state: "done",
      elapsed: 4_200,
      endedAt: 5_000,
    });
  });

  test("is none while the work goes on elsewhere", () => {
    const state = play(
      ...announced("a", "chat-ui", 1_000, "`bun test`"),
      listed([subagent("a")], 2_000),
      listed([], 3_000),
    );

    expect(backgroundEnd(state, endOf(state))).toBeNull();
  });
  test("is told once work that left the list while running ends", () => {
    const state = play(
      ...announced("a", "chat-ui", 1_000, "`bun test`"),
      listed([subagent("a")], 2_000),
      listed([], 3_000),
      ...ended("a", 1_000, 9_000),
    );

    expect(backgroundEnd(state, endOf(state))).toMatchObject({
      state: "done",
      elapsed: 8_000,
      endedAt: 9_000,
    });
  });

  test("keeps how a run ended when the subagent is resumed and ends again", () => {
    const state = play(
      ...announced("a", "chat-ui", 1_000),
      listed([subagent("a")], 2_000),
      ...ended("a", 1_000, 5_000),
      listed([], 6_000),
      update({
        sessionUpdate: "subagent_update",
        sessionId: "a",
        state: { state: "running" },
        _meta: { acpAdapter: { startedAt: 7_000 } },
      } as SessionUpdate),
      update({ sessionUpdate: "state_update", state: "running" }, undefined, "a"),
      listed([subagent("a")], 7_000),
    );
    const first = endOf(state);

    expect(backgroundEnd(state, first)).toEqual({
      name: "chat-ui",
      state: "done",
      elapsed: 4_000,
      endedAt: 5_000,
    });

    const later = [
      update(
        { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" },
        undefined,
        "a",
      ),
      update({
        sessionUpdate: "subagent_update",
        sessionId: "a",
        state: { state: "idle" },
        _meta: { acpAdapter: { startedAt: 7_000, endedAt: 20_000 } },
      } as SessionUpdate),
      listed([], 20_000),
    ].reduce(reduce, state);

    expect(backgroundEnd(later, first)).toMatchObject({ elapsed: 4_000, endedAt: 5_000 });
  });
});

describe("backgroundLine", () => {
  test("a shell that failed stays failed once its line has left the list", () => {
    const state = play(
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" }),
      listed([terminal("t1")], 1_000),
      update({
        sessionUpdate: "terminal_update",
        terminalId: "t1",
        exitStatus: { exitCode: 2 },
        _meta: { acpAdapter: { status: "failed", durationMs: 4_200 } },
      } as SessionUpdate),
      listed([], 5_000),
    );

    expect(backgroundLines(state, 5_000 + BACKGROUND_LINGER)).toEqual([]);
    expect(backgroundLine(state, { type: "terminal", id: "t1" }, 99_000)).toMatchObject({
      state: "failed",
      elapsed: 4_200,
    });
  });
});
