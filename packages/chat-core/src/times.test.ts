import { describe, expect, test } from "vitest";
import type { ContentBlock, SessionUpdate } from "./acp.ts";
import { type ChatEvent, lastTurn, reduce } from "./reduce.ts";
import {
  type AskEntry,
  type ChatState,
  type CompactionEntry,
  type Entry,
  initialState,
  type MessageEntry,
  type ToolEntry,
} from "./state.ts";

const SESSION = "s1";

/** `update` as it arrived at `ms` on this Chat's clock. */
function at(ms: number, update: Record<string, unknown>, sessionId = SESSION): ChatEvent {
  return { type: "update", notification: { sessionId, update: update as SessionUpdate }, at: ms };
}

function play(...events: ChatEvent[]): ChatState {
  return events.reduce(reduce, initialState(SESSION));
}

const text = (t: string): ContentBlock => ({ type: "text", text: t });
const told = (times: Record<string, number>) => ({ _meta: { acpAdapter: times } });

const running = (ms: number, over: Record<string, unknown> = {}) =>
  at(ms, { sessionUpdate: "state_update", state: "running", ...over });
const idle = (ms: number, over: Record<string, unknown> = {}) =>
  at(ms, { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn", ...over });
const replayed = (ms: number, sessionId = SESSION) =>
  at(ms, { sessionUpdate: "replay_complete" }, sessionId);

type Of<K extends Entry["kind"]> = K extends MessageEntry["kind"]
  ? MessageEntry
  : Extract<Entry, { kind: K }>;

function find<K extends Entry["kind"]>(state: ChatState, kind: K): Of<K> {
  return state.entries.find((e) => e.kind === kind) as Of<K>;
}

const userChunk = (ms: number) =>
  at(ms, { sessionUpdate: "user_message_chunk", messageId: "u1", content: text("Hi") });
const thoughtChunk = (ms: number) =>
  at(ms, { sessionUpdate: "agent_thought_chunk", messageId: "th1", content: text("Hmm") });

describe("when the user's prompt was taken", () => {
  test("is the agent's own time when it tells one", () => {
    const state = play(
      running(1_000),
      userChunk(2_000),
      at(2_100, { sessionUpdate: "user_message", messageId: "u1", ...told({ at: 500 }) }),
    );

    expect(find(state, "user").at).toEqual({ time: 500, agent: true });
  });

  test("is when it arrived, live, when the agent tells none", () => {
    const state = play(running(1_000), userChunk(2_000), userChunk(2_500));

    expect(find(state, "user").at).toEqual({ time: 2_000, agent: false });
  });

  test("is when the user sent it for a prompt sent here, until the agent tells its own", () => {
    const sent: ChatEvent = {
      type: "prompt-sent",
      id: "p1",
      prompt: [text("Hi")],
      idempotencyKey: "k1",
      at: 900,
    };
    const inserted = play(sent, { type: "prompt-inserted", id: "p1", messageId: "u1" });
    const fromAgent = reduce(
      inserted,
      at(1_200, { sessionUpdate: "user_message", messageId: "u1", ...told({ at: 1_000 }) }),
    );

    expect(find(inserted, "user").at).toEqual({ time: 900, agent: false });
    expect(find(fromAgent, "user").at).toEqual({ time: 1_000, agent: true });
  });

  test("is not known for a prompt that arrives while nothing runs, as in a replay", () => {
    const state = play(userChunk(2_000));

    expect(find(state, "user").at).toBeUndefined();
  });

  test("is not known for an update that came with no time of arrival", () => {
    const state = play(running(1_000), {
      type: "update",
      notification: {
        sessionId: SESSION,
        update: { sessionUpdate: "user_message_chunk", messageId: "u1", content: text("Hi") },
      },
    });

    expect(find(state, "user").at).toBeUndefined();
  });
});

describe("how long the agent thought", () => {
  test("is the agent's own span when it tells one", () => {
    const state = play(
      running(1_000),
      thoughtChunk(2_000),
      at(5_000, {
        sessionUpdate: "agent_thought",
        messageId: "th1",
        ...told({ startedAt: 1_500, endedAt: 4_000 }),
      }),
    );

    expect(find(state, "thought").times).toEqual({
      startedAt: 1_500,
      endedAt: 4_000,
      agent: true,
    });
  });

  test("has an end and no start when the agent recorded only when it was written", () => {
    const state = play(
      thoughtChunk(2_000),
      at(2_100, { sessionUpdate: "agent_thought", messageId: "th1", ...told({ endedAt: 1_800 }) }),
    );

    expect(find(state, "thought").times).toEqual({
      startedAt: null,
      endedAt: 1_800,
      agent: true,
    });
  });

  test("runs, live, from its first chunk while nothing follows it", () => {
    const state = play(running(1_000), thoughtChunk(2_000), thoughtChunk(2_500));

    expect(find(state, "thought").times).toEqual({
      startedAt: 2_000,
      endedAt: null,
      agent: false,
    });
  });

  test("ends, live, when something else follows it", () => {
    const state = play(
      running(1_000),
      thoughtChunk(2_000),
      thoughtChunk(2_500),
      at(3_000, { sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("Ok") }),
    );

    expect(find(state, "thought").times).toEqual({
      startedAt: 2_000,
      endedAt: 3_000,
      agent: false,
    });
  });

  test("ends, live, when the turn ends", () => {
    const state = play(running(1_000), thoughtChunk(2_000), idle(4_000));

    expect(find(state, "thought").times?.endedAt).toBe(4_000);
  });

  test("ends, live, when another thought follows it, and that one when the turn ends", () => {
    const thought = (ms: number, messageId: string) =>
      at(ms, { sessionUpdate: "agent_thought_chunk", messageId, content: text("Hmm") });
    const state = play(running(1_000), thought(2_000, "a"), thought(3_000, "b"), idle(4_000));
    const ends = state.entries.flatMap((e) => (e.kind === "thought" ? [e.times?.endedAt] : []));

    expect(ends).toEqual([3_000, 4_000]);
  });

  test("ends, live, when a thought the agent timed follows it", () => {
    const state = play(
      running(1_000),
      thoughtChunk(2_000),
      at(3_000, { sessionUpdate: "agent_thought", messageId: "b", ...told({ startedAt: 2_500 }) }),
      idle(4_000),
    );
    const times = state.entries.flatMap((e) => (e.kind === "thought" ? [e.times] : []));

    expect(times).toEqual([
      { startedAt: 2_000, endedAt: 3_000, agent: false },
      { startedAt: 2_500, endedAt: null, agent: true },
    ]);
  });

  test("ends again, live, after a late chunk of it comes behind a thought that followed", () => {
    const thought = (ms: number, messageId: string) =>
      at(ms, { sessionUpdate: "agent_thought_chunk", messageId, content: text("Hmm") });
    const state = play(
      running(1_000),
      thought(2_000, "a"),
      thought(3_000, "b"),
      at(3_200, { sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("Ok") }),
      thought(3_500, "a"),
      idle(4_000),
    );
    const ends = state.entries.flatMap((e) => (e.kind === "thought" ? [e.times?.endedAt] : []));

    expect(ends).toEqual([3_500, 3_200]);
  });

  test("ends, live, when what follows it comes after a thought with no times", () => {
    const untimed: ChatEvent = {
      type: "update",
      notification: {
        sessionId: SESSION,
        update: { sessionUpdate: "agent_thought_chunk", messageId: "b", content: text("…") },
      },
    };
    const state = play(
      running(1_000),
      thoughtChunk(2_000),
      untimed,
      at(3_000, { sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("Ok") }),
    );

    expect(find(state, "thought").times?.endedAt).toBe(3_000);
  });

  test("ends, live, when a subagent is announced after it", () => {
    const state = play(
      running(1_000),
      thoughtChunk(2_000),
      at(3_000, { sessionUpdate: "subagent_update", sessionId: "child", title: "Explore" }),
    );

    expect(find(state, "thought").times?.endedAt).toBe(3_000);
  });

  test("ends, live, when a subagent's own first update announces it after it", () => {
    const state = play(
      running(1_000),
      thoughtChunk(2_000),
      at(3_000, { sessionUpdate: "state_update", state: "running" }, "child"),
    );

    expect(find(state, "thought").times?.endedAt).toBe(3_000);
  });

  test("ends, live, when the agent asks something after it", () => {
    const request = {
      sessionId: SESSION,
      title: "Run rm -rf build?",
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" as const }],
    };
    const elicitation = {
      sessionId: SESSION,
      mode: "form" as const,
      message: "Which?",
      requestedSchema: { type: "object" as const, properties: {} },
    };
    const permission = play(running(1_000), thoughtChunk(2_000), {
      type: "permission-asked",
      id: "a1",
      request,
      at: 3_000,
    });
    const asked = play(running(1_000), thoughtChunk(2_000), {
      type: "elicitation-asked",
      id: "a1",
      request: elicitation,
      at: 3_000,
    });

    expect(find(permission, "thought").times?.endedAt).toBe(3_000);
    expect(find(asked, "thought").times?.endedAt).toBe(3_000);
  });

  test("ends, live, in a subagent when an ask adds the tool it is about after it", () => {
    const state = play(
      at(1_000, { sessionUpdate: "state_update", state: "running" }, "child"),
      at(
        2_000,
        { sessionUpdate: "agent_thought_chunk", messageId: "x", content: text("…") },
        "child",
      ),
      {
        type: "permission-asked",
        id: "a1",
        request: {
          sessionId: "child",
          title: "Run it?",
          options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
          subject: { type: "tool_call", toolCall: { toolCallId: "k1", title: "Bash" } },
        },
        at: 3_000,
      },
    );
    const thought = state.subagents.child?.entries.find((e) => e.kind === "thought");

    expect(thought?.kind === "thought" && thought.times?.endedAt).toBe(3_000);
  });

  test("ends, live, when the user's prompt is taken in after it", () => {
    const state = play(
      running(1_000),
      { type: "prompt-sent", id: "p1", prompt: [text("Hi")], idempotencyKey: "k1", at: 1_500 },
      thoughtChunk(2_000),
      { type: "prompt-inserted", id: "p1", messageId: "u1", at: 3_000 },
    );

    expect(find(state, "thought").times?.endedAt).toBe(3_000);
  });
});

describe("how long a compaction ran", () => {
  test("is the agent's own span when it tells one", () => {
    const state = play(
      at(9_000, {
        sessionUpdate: "compaction_update",
        compactionId: "c1",
        status: "completed",
        ...told({ startedAt: 1_000, endedAt: 8_000 }),
      }),
    );

    expect(find(state, "compaction").times).toEqual({
      startedAt: 1_000,
      endedAt: 8_000,
      agent: true,
    });
  });

  test("runs, live, from first seen until it is no longer in progress", () => {
    const compaction = (ms: number, status: string) =>
      at(ms, { sessionUpdate: "compaction_update", compactionId: "c1", status });
    const started = play(running(500), compaction(1_000, "in_progress"));
    const ended = reduce(started, compaction(8_000, "completed"));

    expect((find(started, "compaction") as CompactionEntry).times).toEqual({
      startedAt: 1_000,
      endedAt: null,
      agent: false,
    });
    expect(find(ended, "compaction").times).toEqual({
      startedAt: 1_000,
      endedAt: 8_000,
      agent: false,
    });
  });
});

describe("how long a subagent ran", () => {
  test("is the agent's own span when it tells one", () => {
    const state = play(
      at(9_000, {
        sessionUpdate: "subagent_update",
        sessionId: "child",
        title: "Explore",
        ...told({ startedAt: 1_000, endedAt: 7_000 }),
      }),
    );

    expect(state.subagents.child?.times).toEqual({
      startedAt: 1_000,
      endedAt: 7_000,
      agent: true,
    });
  });

  test("runs, live, from when it was announced until it is idle", () => {
    const child = (ms: number, state: string) =>
      at(ms, { sessionUpdate: "subagent_update", sessionId: "child", state: { state } });
    const started = play(running(500), child(1_000, "running"));
    const ended = reduce(started, child(7_000, "idle"));

    expect(started.subagents.child?.times).toEqual({
      startedAt: 1_000,
      endedAt: null,
      agent: false,
    });
    expect(ended.subagents.child?.times).toEqual({
      startedAt: 1_000,
      endedAt: 7_000,
      agent: false,
    });
  });

  test("runs on, live, when the subagent is set to work again", () => {
    const child = (ms: number, state: string) =>
      at(ms, { sessionUpdate: "subagent_update", sessionId: "child", state: { state } });
    const state = play(
      running(500),
      child(1_000, "running"),
      child(7_000, "idle"),
      child(9_000, "running"),
    );

    expect(state.subagents.child?.times).toEqual({
      startedAt: 1_000,
      endedAt: null,
      agent: false,
    });
  });

  test("ends, live, when it goes idle after its parent did", () => {
    const child = (ms: number, state: string) =>
      at(ms, { sessionUpdate: "subagent_update", sessionId: "child", state: { state } });
    const state = play(running(500), child(1_000, "running"), idle(5_000), child(7_000, "idle"));

    expect(state.subagents.child?.times).toEqual({
      startedAt: 1_000,
      endedAt: 7_000,
      agent: false,
    });
  });

  test("ends, live, when its own session reports it idle after its parent did", () => {
    const state = play(
      running(500),
      at(1_000, {
        sessionUpdate: "subagent_update",
        sessionId: "child",
        state: { state: "running" },
      }),
      idle(5_000),
      at(7_000, { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }, "child"),
    );

    expect(state.subagents.child?.times?.endedAt).toBe(7_000);
  });
});

describe("how long a turn ran", () => {
  test("is the agent's own times when it tells them", () => {
    const state = play(running(1_000, told({ at: 100 })), idle(5_000, told({ at: 900 })));

    expect(lastTurn(state)?.times).toEqual({ startedAt: 100, endedAt: 900, agent: true });
  });

  test("is when it started and ended, live, when the agent tells none", () => {
    const started = play(running(1_000));
    const ended = reduce(started, idle(7_000));

    expect(lastTurn(started)?.times).toEqual({ startedAt: 1_000, endedAt: null, agent: false });
    expect(lastTurn(ended)?.times).toEqual({ startedAt: 1_000, endedAt: 7_000, agent: false });
  });
});

describe("a replay", () => {
  test("keeps no time this Chat took while it replayed", () => {
    const state = play(
      running(1_000),
      userChunk(1_001),
      thoughtChunk(1_002),
      at(1_003, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "in_progress" }),
      at(1_004, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" }),
      idle(1_005),
      replayed(1_006),
    );

    expect(find(state, "user").at).toBeUndefined();
    expect(find(state, "thought").times).toBeUndefined();
    expect((find(state, "tool") as ToolEntry).times).toBeUndefined();
    expect(lastTurn(state)?.times).toBeUndefined();
  });

  test("keeps the times the agent told", () => {
    const state = play(
      running(1_000, told({ at: 100 })),
      userChunk(1_001),
      at(1_002, { sessionUpdate: "user_message", messageId: "u1", ...told({ at: 150 }) }),
      idle(1_005, told({ at: 900 })),
      replayed(1_006),
    );

    expect((find(state, "user") as MessageEntry).at).toEqual({ time: 150, agent: true });
    expect(lastTurn(state)?.times).toEqual({ startedAt: 100, endedAt: 900, agent: true });
  });

  test("of a subagent forgets the times taken in the subagent's own transcript", () => {
    const state = play(
      at(1_000, { sessionUpdate: "state_update", state: "running" }, "child"),
      at(
        1_001,
        { sessionUpdate: "agent_thought_chunk", messageId: "x", content: text("…") },
        "child",
      ),
      replayed(1_002, "child"),
    );
    const thought = state.subagents.child?.entries.find((e) => e.kind === "thought");

    expect(thought?.kind === "thought" && thought.times).toBeUndefined();
  });

  test("of the session forgets the subagent spans taken while it replayed", () => {
    const state = play(
      running(500),
      at(1_000, {
        sessionUpdate: "subagent_update",
        sessionId: "child",
        state: { state: "running" },
      }),
      replayed(1_002),
    );

    expect(state.subagents.child?.times).toBeUndefined();
  });

  test("leaves what comes after it timed live", () => {
    const state = play(replayed(1_000), running(2_000), userChunk(2_500));

    expect(find(state, "user").at).toEqual({ time: 2_500, agent: false });
  });
});

describe("when the agent asked", () => {
  test("is when the ask came", () => {
    const request = {
      sessionId: SESSION,
      title: "Run rm -rf build?",
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" as const }],
    };
    const state = play({ type: "permission-asked", id: "a1", request, at: 3_000 });

    expect((find(state, "ask") as AskEntry).at).toBe(3_000);
  });
});
