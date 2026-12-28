import { describe, expect, test } from "vitest";
import type { SessionUpdate } from "./acp.ts";
import { copiedText } from "./copied.ts";
import { toldAfter } from "./earlier.ts";
import {
  handledCount,
  PROGRESS_SILENCE,
  type Progress,
  type ProgressEntry,
  progressIn,
  progressState,
  progressUnderWay,
} from "./progress.ts";
import { type ChatEvent, isWorking, reduce } from "./reduce.ts";
import { type ChatState, initialState } from "./state.ts";
import { sessionStatus } from "./status.ts";
import { toolDuration, turnSummary } from "./timing.ts";
import { textOf } from "./text.ts";
import { fromV1, type V1Client, type V1Connection } from "./v1.ts";

const told = (over: Record<string, unknown> = {}) => ({
  done: 312,
  failed: 0,
  total: 840,
  now: "assets/a.png",
  at: 5_000,
  ...over,
});

const meta = (progress: unknown) => ({ _meta: { adroitChat: { progress } } });

const at = (ms: number, update: Record<string, unknown>): ChatEvent => ({
  type: "update",
  notification: { sessionId: "s1", update: update as SessionUpdate },
  at: ms,
});

const row = (progress: unknown, over: Record<string, unknown> = {}) => ({
  sessionUpdate: "tool_call_update",
  toolCallId: "p1",
  title: "Convert to WebP",
  kind: "other",
  status: "in_progress",
  ...meta(progress),
  ...over,
});

const play = (...events: ChatEvent[]): ChatState => events.reduce(reduce, initialState("s1"));
const tool = (state: ChatState, id = "p1") =>
  state.entries.find((e) => e.kind === "tool" && e.id === id) as ProgressEntry;

const running = { sessionUpdate: "state_update", state: "running" };
const idle = { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" };

describe("a progress object", () => {
  test("is read whole, with what it may leave out", () => {
    expect(progressIn(meta(told()))).toEqual({ ...told(), failures: [], stopped: false });
    expect(
      progressIn(meta(told({ startedAt: 1_000, failures: ["a.png"], stopped: true }))),
    ).toEqual({ ...told(), startedAt: 1_000, failures: ["a.png"], stopped: true });
    expect(progressIn(meta(told({ total: null, now: null })))).toMatchObject({
      total: null,
      now: null,
    });
  });

  test.each([
    ["nothing", undefined],
    ["null", null],
    ["a list", [1, 2]],
    ["text", "312/840"],
    ["a negative count", told({ done: -1 })],
    ["a count in parts", told({ failed: 0.5 })],
    ["a count as text", told({ done: "312" })],
    ["a total of none", told({ total: 0 })],
    ["no total told", told({ total: undefined })],
    ["what is handled as a number", told({ now: 3 })],
    ["no time", told({ at: undefined })],
    ["a time that is no number", told({ at: Number.NaN })],
    ["a start that is no number", told({ startedAt: "now" })],
    ["failures that are not names", told({ failures: ["a", 2] })],
    ["stopped as text", told({ stopped: "yes" })],
  ])("is ignored when it is %s", (_, progress) => {
    expect(progressIn(meta(progress))).toBeNull();
  });

  test("is none without the Chat's own key", () => {
    expect(progressIn({})).toBeNull();
    expect(progressIn({ _meta: null })).toBeNull();
    expect(progressIn({ _meta: { adroitChat: "x", progress: told() } })).toBeNull();
  });
});

describe("a tool call's progress", () => {
  test("is replaced whole by each update, in the one row", () => {
    const state = play(
      at(0, row(told({ failed: 2, failures: ["a", "b"] }))),
      at(1, row(told({ done: 400 }), { title: undefined })),
    );
    expect(state.entries).toHaveLength(1);
    expect(tool(state).title).toBe("Convert to WebP");
    expect(tool(state).progress).toEqual({
      ...told({ done: 400 }),
      failures: [],
      stopped: false,
    });
  });

  test("stays as last told when an update has none, or one that does not read", () => {
    const state = play(
      at(0, row(told())),
      at(1, { sessionUpdate: "tool_call_update", toolCallId: "p1", status: "completed" }),
      at(2, row("broken", { status: undefined })),
    );
    expect(tool(state)).toMatchObject({ status: "completed", progress: { done: 312 } });
  });

  test("is not there for a call told with a malformed one alone", () => {
    expect(tool(play(at(0, row({ done: 1 })))).progress).toBeUndefined();
  });

  test("survives a replay, timed by its own start and last word", () => {
    const state = play(
      at(90_000, row(told({ done: 0, startedAt: 1_000, at: 1_000 }))),
      at(
        90_000,
        row(told({ done: 840, now: null, startedAt: 1_000, at: 61_000 }), { status: "completed" }),
      ),
      at(90_000, { sessionUpdate: "replay_complete" }),
    );
    expect(tool(state).progress?.done).toBe(840);
    expect(toolDuration(tool(state), 999_999)).toBe(60_000);
  });

  test("counts on from its own start while it runs", () => {
    const state = play(
      at(90_000, row(told({ startedAt: 1_000 }))),
      at(90_000, { sessionUpdate: "replay_complete" }),
    );
    expect(toolDuration(tool(state), 11_000)).toBe(10_000);
  });

  test("keeps a start told once when a later update leaves it out", () => {
    const state = play(
      at(90_000, row(told({ startedAt: 1_000 }))),
      at(90_000, row(told({ done: 840, at: 61_000 }), { status: "completed" })),
    );
    expect(toolDuration(tool(state), 999_999)).toBe(60_000);
  });

  test("keeps the end the agent told, whatever comes after it", () => {
    const acpAdapter = { startedAt: 1_000, endedAt: 9_000 };
    const state = play(
      at(0, {
        ...row(told(), { status: "completed" }),
        _meta: { ...meta(told())._meta, acpAdapter },
      }),
      at(1, { sessionUpdate: "tool_call_update", toolCallId: "p1", title: "Converted" }),
    );
    expect(toolDuration(tool(state), 999_999)).toBe(8_000);
  });

  test("keeps the end the agent told over its own last word", () => {
    const acpAdapter = { startedAt: 1_000, endedAt: 9_000 };
    const own = meta(told({ startedAt: 1_000 }))._meta;
    const state = play(
      at(0, { ...row(told(), { status: "completed" }), _meta: { ...own, acpAdapter } }),
      at(1, row(told({ at: 6_000 }), { status: undefined })),
    );
    expect(toolDuration(tool(state), 999_999)).toBe(8_000);
  });

  test("is timed up to its last word, even one told once it was over", () => {
    const state = play(
      at(0, row(told({ startedAt: 1_000 }), { status: "completed" })),
      at(1, row(told({ startedAt: 1_000, at: 9_000 }), { status: undefined })),
    );
    expect(toolDuration(tool(state), 999_999)).toBe(8_000);
  });

  test("has no length of time when the agent told a start and no end", () => {
    const state = play(
      at(0, { ...row(told()), _meta: { ...meta(told())._meta, acpAdapter: { startedAt: 1_000 } } }),
      at(9_000, { sessionUpdate: "tool_call_update", toolCallId: "p1", status: "completed" }),
    );
    expect(toolDuration(tool(state), 999_999)).toBeNull();
  });

  test("without a start of its own is timed as any call is", () => {
    const state = play(at(1_000, row(told())), at(4_000, row(told(), { status: "completed" })));
    expect(toolDuration(tool(state), 999_999)).toBe(3_000);
  });

  test("begun in earlier history goes on in the row it began", () => {
    const state = toldAfter(
      "s1",
      [[{ sessionId: "s1", update: row(told({ done: 0 })) as SessionUpdate }]],
      [at(1, row(told({ done: 500 }), { title: undefined }))],
    );
    expect(state.entries).toHaveLength(1);
    expect(tool(state)).toMatchObject({ title: "Convert to WebP", progress: { done: 500 } });
  });
});

describe("a row told by a host as it follows a script", () => {
  test.each(["in_progress", "completed", "failed"])(
    "is whole from any one update, %s",
    (status) => {
      const state = play(at(0, row(told({ done: 500 }), { status })));
      expect(state.entries).toHaveLength(1);
      expect(tool(state)).toMatchObject({
        title: "Convert to WebP",
        status,
        progress: { done: 500, total: 840, failures: [] },
      });
    },
  );

  test("takes a title changed midway", () => {
    const state = play(at(0, row(told())), at(1, row(told(), { title: "Optimize" })));
    expect(state.entries).toHaveLength(1);
    expect(tool(state).title).toBe("Optimize");
  });

  test("is as last told once its first entry is read from earlier history", () => {
    const update = (over: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
      sessionId: "s1",
      update: row(told(over), more) as SessionUpdate,
    });
    const state = toldAfter(
      "s1",
      [[update({ done: 0 }), update({ done: 400 }, { title: "Optimize" })]],
      [
        at(1, row(told({ done: 500 }), { title: "Optimize all" })),
        at(2, row(told({ done: 838, failed: 2, now: null }), { title: "Done", status: "failed" })),
      ],
    );
    expect(state.entries).toHaveLength(1);
    expect(tool(state)).toMatchObject({
      title: "Done",
      status: "failed",
      progress: { done: 838, failed: 2, now: null },
    });
  });

  test.each([
    ["no list", {}],
    ["an empty list", { background: [] }],
    ["a list of other work", { background: [{ type: "terminal", terminalId: "t1" }] }],
  ])("goes on over an idle with %s, and the turns after it", (_, listed) => {
    const state = play(
      at(0, running),
      at(1, row(told())),
      at(2, { ...idle, ...listed }),
      at(3, running),
      at(4, { ...idle, ...listed }),
    );
    expect(tool(state).status).toBe("in_progress");
    expect(progressState(tool(state), 5_001)).toBe("running");
    expect(progressUnderWay(state).map((t) => t.id)).toEqual(["p1"]);
    expect(isWorking(state)).toBe(false);
  });

  test("runs on between updates ten seconds apart", () => {
    const state = play(at(5_000, row(told())), at(15_000, row(told({ at: 15_000 }))));
    expect(progressState(tool(state), 24_999)).toBe("running");
  });

  test("stays silent when only its title changes", () => {
    const later = 5_000 + PROGRESS_SILENCE;
    const state = play(at(0, row(told())), at(later, row(told(), { title: "Optimize" })));
    expect(progressState(tool(state), later)).toBe("silent");
  });

  test("is stopped, no longer silent, by a last entry whose time did not move", () => {
    const later = 5_000 + PROGRESS_SILENCE;
    const state = play(
      at(0, row(told())),
      at(later, row(told({ now: null, stopped: true }), { status: "failed" })),
    );
    expect(progressState(tool(state), later)).toBe("stopped");
  });
});

describe("how progress stands", () => {
  const state = (status: string, over: Partial<Progress> = {}, now = 5_000) =>
    progressState(tool(play(at(0, row(told({ ...over }), { status })))), now);

  test("follows the call's status, and whether it stopped short", () => {
    expect(state("pending")).toBe("running");
    expect(state("in_progress")).toBe("running");
    expect(state("completed")).toBe("done");
    expect(state("failed", { failed: 2 })).toBe("failed");
    expect(state("failed", { stopped: true })).toBe("stopped");
    expect(state("cancelled")).toBe("cut-off");
  });

  test("is silent once nothing new was told for the threshold, and only while under way", () => {
    expect(state("in_progress", {}, 5_000 + PROGRESS_SILENCE - 1)).toBe("running");
    expect(state("in_progress", {}, 5_000 + PROGRESS_SILENCE)).toBe("silent");
    expect(state("completed", {}, 5_000 + PROGRESS_SILENCE)).toBe("done");
  });

  test("the threshold is two minutes", () => {
    expect(PROGRESS_SILENCE).toBe(120_000);
  });

  test("runs again when an update comes after a silence", () => {
    const later = 5_000 + PROGRESS_SILENCE;
    const again = play(at(0, row(told())), at(later, row(told({ at: later }))));
    expect(progressState(tool(again), later + 1)).toBe("running");
  });

  test("is cut off when the connection closes, with no length of time made up", () => {
    const closed = play(at(0, row(told({ startedAt: 1_000 }))), {
      type: "connection-closed",
      error: null,
    });
    expect(progressState(tool(closed), 9_000)).toBe("cut-off");
    expect(toolDuration(tool(closed), 9_000)).toBeNull();
    expect(progressUnderWay(closed)).toEqual([]);
  });

  test("the rows under way are those not over, silent ones too, in their order", () => {
    const rows = play(
      at(0, row(told())),
      at(1, row(told(), { toolCallId: "p2", status: "completed" })),
      at(2, row(told({ at: 0 }), { toolCallId: "p3" })),
      at(3, { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "in_progress" }),
    );
    expect(progressUnderWay(rows).map((t) => t.id)).toEqual(["p1", "p3"]);
  });
});

describe("the count of a progress row", () => {
  const count = (over: Record<string, unknown>, status = "in_progress") =>
    handledCount(tool(play(at(0, row(told(over), { status })))));

  test("is how many are handled, failed ones too, of how many", () => {
    expect(count({ done: 498, failed: 12 })).toBe("510 / 840");
    expect(count({ done: 1_204, total: 12_000 })).toBe("1,204 / 12,000");
  });

  test("is the count alone without a total, or once all of it is done", () => {
    expect(count({ done: 1_204, total: null })).toBe("1,204");
    expect(count({ done: 840 }, "completed")).toBe("840");
  });

  test("keeps the total when not all of it was handled, or some of it failed", () => {
    expect(count({ done: 830 }, "completed")).toBe("830 / 840");
    expect(count({ done: 838, failed: 2 }, "failed")).toBe("840 / 840");
  });
});

describe("progress beside the agent's work", () => {
  test("never makes an idle session look at work", () => {
    const state = play(at(0, running), at(1_000, idle), at(2_000, row(told())));
    expect(isWorking(state)).toBe(false);
    expect(sessionStatus(state)).toMatchObject({ phase: "your-turn", background: 0 });
  });

  test("is not one of the turn's tools", () => {
    const state = play(
      at(0, running),
      at(1, { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" }),
      at(2, row(told())),
      at(3, idle),
    );
    const turn = state.entries.find((e) => e.kind === "turn");
    expect(turn?.kind === "turn" && turnSummary(state.entries, turn).tools).toBe(1);
  });

  test("is no answer to the prompt that waits on the agent", () => {
    const sent: ChatEvent = {
      type: "prompt-sent",
      id: "s",
      prompt: [{ type: "text", text: "hi" }],
      idempotencyKey: "k",
      at: 0,
    };
    const waiting = play(at(0, row(told())), sent, at(1, row(told({ done: 313 }))));
    expect(waiting.awaiting).toBe("s");
    expect(play(sent, at(1, row(told()))).awaiting).toBe("s");
    const output = {
      sessionUpdate: "tool_call_content_chunk",
      toolCallId: "p1",
      content: { type: "content", content: { type: "text", text: "a.png" } },
    };
    expect(play(at(0, row(told())), sent, at(1, output)).awaiting).toBe("s");
  });

  test("does not show that the agent has its sign-in", () => {
    const state = play(
      { type: "sign-in-required", reason: "signed_out" },
      at(0, running),
      at(1, row(told())),
    );
    expect(state.signIn).not.toBeNull();
  });

  test("does not end the thought it comes in the middle of", () => {
    const thinking = {
      sessionUpdate: "agent_thought_chunk",
      messageId: "t1",
      content: { type: "text", text: "Hmm" },
    };
    const state = play(at(0, running), at(1, thinking), at(2, row(told())));
    const thought = state.entries.find((e) => e.kind === "thought");
    expect(thought?.kind === "thought" && thought.times?.endedAt).toBeNull();
  });

  test("does not part a turn from its prompt told after it", () => {
    const prompt = {
      sessionUpdate: "user_message",
      messageId: "u1",
      content: [{ type: "text", text: "hi" }],
    };
    const state = play(at(0, running), at(1, row(told())), at(2, prompt));
    expect(state.entries.map((e) => e.kind)).toEqual(["tool", "user", "turn"]);
  });

  test("copies as its title and what failed", () => {
    const some = play(at(0, row(told({ failed: 1, failures: ["a.png"] }))));
    expect(copiedText(tool(some), some)).toBe("Convert to WebP\n\na.png");
    const none = play(at(0, row(told())));
    expect(copiedText(tool(none), none)).toBe("Convert to WebP");
  });
});

describe("progress from a v1 agent side", () => {
  function connected() {
    let client: V1Client | null = null;
    let state = initialState("s1");
    const connection: V1Connection = {
      sessionId: "s1",
      prompt: () => new Promise(() => {}),
      cancel: async () => {},
      connect(next) {
        client = next;
        return () => {};
      },
    };
    fromV1(connection).connect({
      sessionUpdate(notification) {
        state = reduce(state, { type: "update", notification });
      },
      requestPermission: () => new Promise(() => {}),
      createElicitation: () => new Promise(() => {}),
    });
    return {
      tell: (update: object) =>
        client?.sessionUpdate({ sessionId: "s1", update } as Parameters<
          V1Client["sessionUpdate"]
        >[0]),
      get state() {
        return state;
      },
    };
  }

  test("starts with tool_call and goes on with tool_call_update", () => {
    const side = connected();
    side.tell(row(told({ done: 0 }), { sessionUpdate: "tool_call" }));
    side.tell(row(told({ done: 9 })));
    expect(side.state.entries).toHaveLength(1);
    expect(tool(side.state).progress?.done).toBe(9);
  });

  test("leaves a reply that is streaming the one message", () => {
    const side = connected();
    const say = (text: string) =>
      side.tell({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
    side.tell(row(told(), { sessionUpdate: "tool_call" }));
    say("Hello, ");
    side.tell(row(told({ done: 313 })));
    say("wor");
    side.tell({ sessionUpdate: "tool_call_update", toolCallId: "p1", status: "completed" });
    say("ld");
    const replies = side.state.entries.flatMap((e) =>
      e.kind === "agent" ? [textOf(e.content)] : [],
    );
    expect(replies).toEqual(["Hello, world"]);
  });
});
