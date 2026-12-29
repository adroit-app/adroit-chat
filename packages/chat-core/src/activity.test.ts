import { describe, expect, test } from "vitest";
import type { ContentBlock, SessionUpdate } from "./acp.ts";
import { currentActivity, heldActivity } from "./activity.ts";
import type { Activity } from "./connection.ts";
import { type ChatEvent, reduce } from "./reduce.ts";
import { type ChatState, initialState } from "./state.ts";

const SESSION = "s1";

const update = (at: number, update: Record<string, unknown>, sessionId = SESSION): ChatEvent => ({
  type: "update",
  notification: { sessionId, update: update as SessionUpdate },
  at,
});
const text = (t: string): ContentBlock => ({ type: "text", text: t });
const play = (...events: ChatEvent[]): ChatState => events.reduce(reduce, initialState(SESSION));
const doing = (...events: ChatEvent[]) => currentActivity(play(...events));

const running = (at: number, session?: string) =>
  update(at, { sessionUpdate: "state_update", state: "running" }, session);
const idle = (at: number, session?: string) =>
  update(at, { sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }, session);
const said = (at: number, t = "ok") =>
  update(at, { sessionUpdate: "agent_message_chunk", messageId: "a1", content: text(t) });
const thought = (at: number, t = "hmm") =>
  update(at, { sessionUpdate: "agent_thought_chunk", messageId: "t1", content: text(t) });
const tool = (at: number, status: string, more: Record<string, unknown> = {}) =>
  update(at, {
    sessionUpdate: "tool_call_update",
    toolCallId: "c1",
    title: "Run",
    kind: "execute",
    status,
    ...more,
  });
const told = (at: number, activity: Activity | null): ChatEvent => ({
  type: "activity-changed",
  activity,
  at,
});
const sent = (at: number): ChatEvent => ({
  type: "prompt-sent",
  id: "p1",
  prompt: [text("go")],
  idempotencyKey: "k1",
  at,
});
const asked = (at: number): ChatEvent => ({
  type: "permission-asked",
  id: "ask1",
  request: { sessionId: SESSION, title: "Run?", options: [] },
  at,
});

const THINKING: Activity = { type: "thinking", startedAt: 5000, tokens: 350 };
const WRITING: Activity = {
  type: "tool_input",
  name: "Write",
  kind: "edit",
  path: "/work/mock.html",
  lines: 312,
  startedAt: 6000,
};

describe("work the agent tells nothing of", () => {
  test("a session at rest does nothing", () => {
    expect(doing()).toBeNull();
    expect(doing(running(1000), said(2000), idle(3000))).toBeNull();
  });

  test("counts from the prompt until anything arrives, however the turn begins", () => {
    const working = { type: "working", startedAt: 1000 };
    expect(doing(sent(1000))).toEqual(working);
    expect(doing(sent(1000), running(3000))).toEqual(working);
  });

  test("a turn no prompt began counts from when it began, by the agent's time where it told one", () => {
    expect(doing(running(3000))).toEqual({ type: "working", startedAt: 3000 });
    const timed = update(3000, {
      sessionUpdate: "state_update",
      state: "running",
      _meta: { acpAdapter: { at: 2000 } },
    });
    expect(doing(timed)).toEqual({ type: "working", startedAt: 2000 });
  });

  test("a queued prompt taken in after a turn counts from then", () => {
    const state = play(running(1000), sent(2000), idle(9000), {
      type: "prompt-inserted",
      id: "p1",
      messageId: "u1",
      at: 9500,
    });
    expect(currentActivity(state)).toEqual({ type: "working", startedAt: 9500 });
  });

  test("counts anew from each word, thought and tool call that ends", () => {
    expect(doing(running(1000), said(4000))).toEqual({ type: "working", startedAt: 4000 });
    expect(doing(running(1000), thought(4000))).toEqual({ type: "working", startedAt: 4000 });
    expect(doing(running(1000), tool(2000, "in_progress"), tool(8000, "completed"))).toEqual({
      type: "working",
      startedAt: 8000,
    });
  });

  test("what draws nothing in the conversation does not restart the count", () => {
    const terminal = update(8000, {
      sessionUpdate: "terminal_output_chunk",
      terminalId: "bg",
      data: "",
    });
    const usage = update(8000, { sessionUpdate: "usage_update", used: 1, size: 2 });
    const tally = update(8000, {
      sessionUpdate: "agent_thought_chunk",
      messageId: "t9",
      content: text(""),
      _meta: { acpAdapter: { thinkingTokens: 40 } },
    });
    const again = running(8000);
    for (const quiet of [terminal, usage, tally, again]) {
      expect(doing(running(1000), said(2000), quiet)).toEqual({ type: "working", startedAt: 2000 });
    }
  });
});

describe("a row that moves by itself", () => {
  test("a tool under way leaves nothing more to say", () => {
    expect(doing(running(1000), tool(2000, "pending"))).toBeNull();
    expect(doing(running(1000), tool(2000, "in_progress"))).toBeNull();
  });

  test("a tool left open by an earlier turn, or one that tells its progress, does not count", () => {
    const working = { type: "working", startedAt: 4000 };
    expect(doing(running(1000), tool(2000, "in_progress"), idle(3000), running(4000))).toEqual(
      working,
    );
    const progress = tool(5000, "in_progress", {
      _meta: { adroitChat: { progress: { done: 1, failed: 0, total: 9, now: null, at: 5000 } } },
    });
    expect(doing(running(4000), progress)).toEqual(working);
  });

  test("a tool the agent lists in the background does not count", () => {
    const listed = update(3000, {
      sessionUpdate: "state_update",
      state: "running",
      background: [{ type: "tool_call", toolCallId: "c1" }],
    });
    expect(doing(running(1000), tool(2000, "in_progress"), listed)).toEqual({
      type: "working",
      startedAt: 2000,
    });
    const other = tool(4000, "in_progress", { toolCallId: "c2" });
    expect(doing(running(1000), tool(2000, "in_progress"), listed, other)).toBeNull();
  });

  test("a subagent counts until it ends, unless it runs in the background", () => {
    const announced = update(2000, { sessionUpdate: "subagent_update", sessionId: "sub" });
    const child = [running(1000), announced, running(2500, "sub")];
    expect(doing(...child)).toBeNull();
    expect(doing(...child, idle(7000, "sub"))).toEqual({ type: "working", startedAt: 7000 });
    const listed = update(3000, {
      sessionUpdate: "state_update",
      state: "running",
      background: [{ type: "subagent", sessionId: "sub" }],
    });
    expect(doing(...child, listed)).toMatchObject({ type: "working" });
  });

  test("a compaction counts until it ends", () => {
    const compaction = (at: number, status: string) =>
      update(at, { sessionUpdate: "compaction_update", compactionId: "x", status });
    expect(doing(running(1000), compaction(2000, "in_progress"))).toBeNull();
    expect(
      doing(running(1000), compaction(2000, "in_progress"), compaction(9000, "completed")),
    ).toEqual({ type: "working", startedAt: 9000 });
  });
});

describe("what the agent tells it is doing", () => {
  test("is what it does, each telling in place of the one before", () => {
    expect(doing(running(1000), told(5000, THINKING))).toEqual(THINKING);
    expect(doing(running(1000), told(5000, THINKING), told(6000, WRITING))).toEqual(WRITING);
  });

  test("wins over a tool under way", () => {
    expect(doing(running(1000), tool(2000, "in_progress"), told(6000, WRITING))).toEqual(WRITING);
  });

  test("is over when told so, and the count begins anew", () => {
    expect(doing(running(1000), told(5000, THINKING), told(9000, null))).toEqual({
      type: "working",
      startedAt: 9000,
    });
  });

  test("never outlives its turn, told so or not", () => {
    expect(doing(running(1000), told(5000, THINKING), idle(9000))).toBeNull();
    expect(doing(running(1000), told(5000, THINKING), idle(9000), running(10_000))).toEqual({
      type: "working",
      startedAt: 10_000,
    });
    expect(
      doing(running(1000), told(5000, THINKING), { type: "connection-closed", error: null }),
    ).toBeNull();
  });

  test("told while no turn runs, it is not kept for the next one", () => {
    expect(doing(told(500, THINKING), running(1000))).toEqual({
      type: "working",
      startedAt: 1000,
    });
  });

  test("thinking gives way to the thinking's own text", () => {
    expect(doing(running(1000), told(5000, THINKING), thought(5100))).toBeNull();
    expect(doing(running(1000), told(5000, THINKING), thought(5100, ""))).toEqual(THINKING);
  });

  test("thinking shows beside a thought of an earlier turn, or one folded or passed since", () => {
    const compacted = update(3000, {
      sessionUpdate: "compaction_update",
      compactionId: "x",
      status: "completed",
    });
    const subagent = update(3000, { sessionUpdate: "subagent_update", sessionId: "sub" });
    const before = [running(1000), thought(2000)];
    expect(doing(...before, idle(3000), running(4000), told(5000, THINKING))).toEqual(THINKING);
    expect(doing(...before, compacted, told(5000, THINKING))).toEqual(THINKING);
    expect(doing(...before, subagent, told(5000, THINKING))).toEqual(THINKING);
  });

  test("thinking begun after a thought ended shows beside its text", () => {
    const ended = update(3000, {
      sessionUpdate: "agent_thought",
      messageId: "t1",
      content: [text("hmm")],
      _meta: { acpAdapter: { startedAt: 2000, endedAt: 3000 } },
    });
    const next: Activity = { type: "thinking", startedAt: 4000 };
    expect(doing(running(1000), ended, told(4000, next))).toEqual(next);
    const same: Activity = { type: "thinking", startedAt: 2000 };
    expect(doing(running(1000), told(2000, same), ended)).toBeNull();
  });

  test("a call made after it ends it, before the agent says so", () => {
    expect(doing(running(1000), told(6000, WRITING), tool(9000, "pending"))).toBeNull();
    expect(doing(running(1000), told(5000, THINKING), tool(9000, "pending"))).toBeNull();
  });

  test("news of a call made before, or of a host's progress, leaves it", () => {
    const progress = update(9000, {
      sessionUpdate: "tool_call_update",
      toolCallId: "p1",
      title: "Convert",
      status: "in_progress",
      _meta: { adroitChat: { progress: { done: 1, failed: 0, total: 9, now: null, at: 9000 } } },
    });
    for (const news of [tool(9000, "completed"), progress]) {
      expect(doing(running(1000), tool(2000, "in_progress"), told(6000, WRITING), news)).toEqual(
        WRITING,
      );
    }
  });

  test("a reply being written ends it", () => {
    expect(doing(running(1000), told(5000, THINKING), said(8000))).toEqual({
      type: "working",
      startedAt: 8000,
    });
  });

  test("a reply told whole ends it, but not what is told of one written before", () => {
    const whole = (at: number, more: Record<string, unknown> = {}) =>
      update(at, { sessionUpdate: "agent_message", messageId: "a1", ...more });
    const reply = { content: [text("ok")] };
    expect(doing(running(1000), told(2000, WRITING), whole(3000, reply))).toEqual({
      type: "working",
      startedAt: 3000,
    });
    expect(doing(running(1000), said(1500), told(2000, WRITING), whole(3000, reply))).toEqual(
      WRITING,
    );
    expect(doing(running(1000), told(2000, WRITING), whole(3000))).toEqual(WRITING);
  });

  test("a type not known is as nothing told, and does not restart the count", () => {
    const unknown = { type: "dreaming", startedAt: 1 } as unknown as Activity;
    expect(doing(running(1000), told(5000, unknown), told(6000, unknown))).toEqual({
      type: "working",
      startedAt: 1000,
    });
    expect(doing(running(1000), told(5000, THINKING), told(6000, unknown))).toEqual({
      type: "working",
      startedAt: 6000,
    });
  });
});

describe("what the agent told until just now", () => {
  const held = (...events: ChatEvent[]) => heldActivity(play(...events));
  const over = [running(1000), told(5000, THINKING), told(9000, null)];

  test("is held from when it was over, whatever tool runs beside it", () => {
    expect(held(...over)).toEqual({ activity: THINKING, at: 9000 });
    expect(held(...over, told(9500, null))).toEqual({ activity: THINKING, at: 9000 });
    expect(
      held(running(1000), tool(2000, "in_progress"), told(5000, THINKING), told(9000, null)),
    ).toEqual({ activity: THINKING, at: 9000 });
  });

  test("is not held while it still goes on, or once the next was told", () => {
    expect(held(running(1000), told(5000, THINKING))).toBeNull();
    expect(held(...over, told(9000, WRITING))).toBeNull();
  });

  test("gives way to what comes next, even at the same instant", () => {
    expect(held(...over, said(9000))).toBeNull();
    expect(held(...over, tool(9000, "pending"))).toBeNull();
    expect(held(...over, asked(9000))).toBeNull();
    expect(held(...over, idle(9000))).toBeNull();
    const waiting = update(9000, { sessionUpdate: "state_update", state: "requires_action" });
    expect(held(...over, waiting)).toBeNull();
  });

  test("is not held where the call or the text took its place before it was told over", () => {
    expect(
      held(running(1000), told(6000, WRITING), tool(9000, "pending"), told(9001, null)),
    ).toBeNull();
    expect(held(running(1000), told(5000, THINKING), thought(6000), told(9000, null))).toBeNull();
  });
});

describe("an agent that waits on the user", () => {
  test("does nothing meanwhile, whatever it told before", () => {
    expect(doing(running(1000), asked(2000))).toBeNull();
    expect(doing(running(1000), told(1500, THINKING), asked(2000))).toBeNull();
    const waiting = update(2000, { sessionUpdate: "state_update", state: "requires_action" });
    expect(doing(running(1000), waiting)).toBeNull();
  });

  test("goes on while only a subagent in the background waits", () => {
    const child = update(1500, { sessionUpdate: "subagent_update", sessionId: "sub" });
    const listed = update(1600, {
      sessionUpdate: "state_update",
      state: "running",
      background: [{ type: "subagent", sessionId: "sub" }],
    });
    const childAsked: ChatEvent = {
      type: "permission-asked",
      id: "ask1",
      request: { sessionId: "sub", title: "Run?", options: [] },
      at: 2000,
    };
    const waiting = [running(1000), child, running(1550, "sub"), listed, childAsked];
    expect(doing(...waiting, said(3000))).toEqual({ type: "working", startedAt: 3000 });
    const answered: ChatEvent = {
      type: "permission-answered",
      id: "ask1",
      outcome: { outcome: "cancelled" },
      at: 60_000,
    };
    const count = doing(running(1000), child, running(1550, "sub"), listed);
    expect(doing(...waiting)).toEqual(count);
    expect(doing(...waiting, answered)).toEqual(count);
  });

  test("told that it goes on beside an open question, it does what it told", () => {
    expect(doing(running(1000), asked(2000), told(3000, THINKING))).toEqual(THINKING);
  });

  test("counts from the user's answer", () => {
    const answered: ChatEvent = {
      type: "permission-answered",
      id: "ask1",
      outcome: { outcome: "cancelled" },
      at: 60_000,
    };
    expect(doing(running(1000), asked(2000), answered)).toEqual({
      type: "working",
      startedAt: 60_000,
    });
  });
});
