import { describe, expect, test } from "vitest";
import type { ContentBlock, SessionUpdate } from "./acp.ts";
import { chatError } from "./errors.ts";
import { canStop, type ChatEvent, isWorking, lastTurn, queued, reduce } from "./reduce.ts";
import { type ChatState, type Entry, initialState } from "./state.ts";

const SESSION = "s1";

function update(update: SessionUpdate, sessionId = SESSION): ChatEvent {
  return { type: "update", notification: { sessionId, update } };
}

function text(t: string): ContentBlock {
  return { type: "text", text: t };
}

function play(...events: ChatEvent[]): ChatState {
  return events.reduce(reduce, initialState(SESSION));
}

function kinds(entries: Entry[]): string[] {
  return entries.map((e) => e.kind);
}

const running = update({ sessionUpdate: "state_update", state: "running" });

describe("foreground work", () => {
  test("a session starts idle", () => {
    expect(play().activity).toBe("idle");
    expect(isWorking(play())).toBe(false);
  });

  test("work reported running opens a turn", () => {
    const state = play(running);

    expect(state.activity).toBe("running");
    expect(kinds(state.entries)).toEqual(["turn"]);
    expect(lastTurn(state)).toMatchObject({ outcome: "running" });
    expect(isWorking(state)).toBe(true);
  });

  test("a repeated running snapshot opens no second turn", () => {
    const state = play(running, running);

    expect(kinds(state.entries)).toEqual(["turn"]);
  });

  test("work blocked on the user is still the same turn", () => {
    const state = play(
      running,
      update({ sessionUpdate: "state_update", state: "requires_action" }),
      running,
    );

    expect(kinds(state.entries)).toEqual(["turn"]);
    expect(state.activity).toBe("running");
  });

  test("idle ends the turn with its stop reason and usage", () => {
    const usage = { inputTokens: 10, outputTokens: 20, totalTokens: 30 };
    const state = play(
      running,
      update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn", usage }),
    );

    expect(lastTurn(state)).toMatchObject({ outcome: "ended", stopReason: "end_turn", usage });
    expect(state.activity).toBe("idle");
  });

  test("a turn the user stopped reads as cancelled", () => {
    const state = play(
      running,
      { type: "cancel-requested" },
      update({ sessionUpdate: "state_update", state: "idle", stopReason: "cancelled" }),
    );

    expect(lastTurn(state)).toMatchObject({ outcome: "cancelled" });
    expect(state.cancelling).toBe(false);
  });

  test("a turn that failed keeps the agent's error message", () => {
    const state = play(
      running,
      update({
        sessionUpdate: "state_update",
        state: "idle",
        stopReason: "error",
        error: { code: -32603, message: "Claude Code exited" },
      }),
    );

    expect(lastTurn(state)).toMatchObject({
      outcome: "failed",
      error: { summary: "Claude Code exited", code: -32603, message: "Claude Code exited" },
    });
  });

  test("a turn that failed keeps the whole error, summed up by the reason in its data", () => {
    const data = { reason: "the model is overloaded", retryAfter: 30 };
    const state = play(
      running,
      update({
        sessionUpdate: "state_update",
        state: "idle",
        stopReason: "error",
        error: { code: -32603, message: "Internal error", data },
      }),
    );

    expect(lastTurn(state)?.error).toEqual({
      summary: "the model is overloaded",
      code: -32603,
      message: "Internal error",
      data,
    });
  });

  test("a turn that failed without saying how says it failed", () => {
    const state = play(
      running,
      update({ sessionUpdate: "state_update", state: "idle", stopReason: "error" }),
    );

    expect(lastTurn(state)?.error).toMatchObject({ summary: "The turn failed", code: null });
  });

  test("idle without a turn running ends nothing", () => {
    const state = play(update({ sessionUpdate: "state_update", state: "idle" }));

    expect(state.entries).toEqual([]);
  });

  test("a state the client does not know is not idle", () => {
    const state = play(update({ sessionUpdate: "state_update", state: "unknown" }));

    expect(state.activity).toBe("unknown");
    expect(isWorking(state)).toBe(false);
  });

  test.each([
    ["nothing", [], false],
    ["a shell", [{ type: "terminal", terminalId: "t1" }], false],
    ["a subagent", [{ type: "subagent", sessionId: "a1" }], false],
    ["a task", [{ type: "_acp-adapter/task", taskId: "k1" }], false],
    ["work the agent cannot name", [{ type: "_acp-adapter/unreported-work" }], true],
    [
      "it beside a shell",
      [{ type: "terminal", terminalId: "t1" }, { type: "_acp-adapter/unreported-work" }],
      true,
    ],
  ])(
    "whether there is something to stop after the turn, with %s in the background",
    (_, background, stops) => {
      const idle = { sessionUpdate: "state_update", state: "idle", background } as SessionUpdate;
      const state = play(update(idle));

      expect(canStop(state)).toBe(stops);
      expect(canStop(play(update(idle), { type: "connection-closed", error: null }))).toBe(false);
    },
  );

  test("the background work list is kept as last reported", () => {
    const state = play(
      update({
        sessionUpdate: "state_update",
        state: "idle",
        background: [{ type: "terminal", terminalId: "t1" }],
      }),
    );

    expect(state.background).toEqual([{ type: "terminal", terminalId: "t1" }]);
  });
});

describe("messages", () => {
  test("chunks with one message id are joined in one message", () => {
    const state = play(
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("Hello, ") }),
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("world") }),
    );

    expect(state.entries).toEqual([
      { kind: "agent", id: "m1", content: [text("Hello, "), text("world")] },
    ]);
  });

  test("a full update replaces what the chunks gathered, and later chunks append to it", () => {
    const state = play(
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("A") }),
      update({ sessionUpdate: "agent_message", messageId: "m1", content: [text("C")] }),
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("D") }),
    );

    expect(state.entries[0]).toMatchObject({ content: [text("C"), text("D")] });
  });

  test("an update without content leaves the content as it is", () => {
    const state = play(
      update({ sessionUpdate: "agent_message", messageId: "m1", content: [text("keep")] }),
      update({ sessionUpdate: "agent_message", messageId: "m1" }),
    );

    expect(state.entries[0]).toMatchObject({ content: [text("keep")] });
  });

  test("an entity keeps the place its first update gave it", () => {
    const state = play(
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("a") }),
      update({ sessionUpdate: "tool_call_update", toolCallId: "c1", title: "Read" }),
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("b") }),
    );

    expect(kinds(state.entries)).toEqual(["agent", "tool"]);
  });

  test("a thought and a message may share an id and stay two entries", () => {
    const state = play(
      update({ sessionUpdate: "agent_thought_chunk", messageId: "m1", content: text("hmm") }),
      update({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("ok") }),
    );

    expect(kinds(state.entries)).toEqual(["thought", "agent"]);
  });

  test("the user's messages come from the agent, as it inserted them", () => {
    const state = play(
      update({ sessionUpdate: "user_message", messageId: "u1", content: [text("hello")] }),
    );

    expect(state.entries).toEqual([{ kind: "user", id: "u1", content: [text("hello")] }]);
  });

  test("a message between sessions keeps who sent it", () => {
    const state = play(
      update({ sessionUpdate: "session_message", messageId: "x1", senderSessionId: "parent" }),
      update({ sessionUpdate: "session_message_chunk", messageId: "x1", content: text("Do it") }),
    );

    expect(state.entries).toEqual([
      {
        kind: "session-message",
        id: "x1",
        senderSessionId: "parent",
        recipientSessionId: null,
        content: [text("Do it")],
      },
    ]);
  });
});

describe("a turn's prompt", () => {
  const said = (id: string) =>
    update({ sessionUpdate: "user_message", messageId: id, content: [text(id)] });
  const replied = (id: string) =>
    update({ sessionUpdate: "agent_message_chunk", messageId: id, content: text(id) });
  const ended = update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" });
  const cancelled = update({
    sessionUpdate: "state_update",
    state: "idle",
    stopReason: "cancelled",
  });

  test("a prompt taken in after its turn began stands before the turn, as acp-adapter tells them", () => {
    const state = play(running, said("u1"), replied("a1"), ended, running, said("u2"));

    expect(kinds(state.entries)).toEqual(["user", "turn", "agent", "user", "turn"]);
  });

  test("a prompt the Chat inserts after its turn began stands before the turn", () => {
    const state = play(
      { type: "prompt-sent", id: "p1", prompt: [text("go")], idempotencyKey: "k1", at: 1000 },
      running,
      { type: "prompt-inserted", id: "p1", messageId: "u1" },
      said("u1"),
    );

    expect(kinds(state.entries)).toEqual(["user", "turn"]);
  });

  test("a prompt told before its turn began stays before it", () => {
    const state = play(said("u1"), running, replied("a1"), ended, said("u2"), running);

    expect(kinds(state.entries)).toEqual(["user", "turn", "agent", "user", "turn"]);
  });

  test("a prompt taken into a turn that has its own stays where it came", () => {
    const after = play(running, said("u1"), replied("a1"), said("u2"));
    const before = play(said("u1"), running, replied("a1"), said("u2"));

    expect(kinds(after.entries)).toEqual(["user", "turn", "agent", "user"]);
    expect(kinds(before.entries)).toEqual(["user", "turn", "agent", "user"]);
  });

  test.each([
    ["a notice", update({ sessionUpdate: "notice", severity: "info", title: "Retrying" })],
    [
      "a compaction",
      update({ sessionUpdate: "compaction_update", compactionId: "k1", status: "completed" }),
    ],
  ])(
    "a prompt told before its turn, with %s between, keeps the turn and the prompts taken into it",
    (_, between) => {
      const state = play(said("u1"), between, running, said("u2"));

      expect(kinds(state.entries).filter((k) => k !== "notice" && k !== "compaction")).toEqual([
        "user",
        "turn",
        "user",
      ]);
      expect(state.entries.at(-1)).toMatchObject({ kind: "user", id: "u2" });
    },
  );

  test("a prompt taken into a turn that worked without one stays after that work", () => {
    const state = play(running, replied("a1"), said("u1"));

    expect(kinds(state.entries)).toEqual(["turn", "agent", "user"]);
  });

  test("a turn stopped before it replied keeps its prompt from the next turn's", () => {
    const state = play(running, said("u1"), cancelled, running, said("u2"));

    expect(kinds(state.entries)).toEqual(["user", "turn", "user", "turn"]);
    expect(state.entries[1]).toMatchObject({ outcome: "cancelled" });
    expect(state.entries[3]).toMatchObject({ outcome: "running" });
  });

  test("a prompt taken into the turn before is not the next turn's own", () => {
    const state = play(
      running,
      said("u1"),
      replied("a1"),
      said("u2"),
      cancelled,
      running,
      said("u3"),
    );

    expect(kinds(state.entries)).toEqual(["user", "turn", "agent", "user", "user", "turn"]);
    expect(state.entries.at(-2)).toMatchObject({ kind: "user", id: "u3" });
  });

  test("a prompt told after the turn before ended is the next turn's own", () => {
    const state = play(running, said("u1"), replied("a1"), ended, said("u2"), running, said("u3"));

    expect(kinds(state.entries)).toEqual(["user", "turn", "agent", "user", "turn", "user"]);
  });

  test("a prompt told before one turn is not the prompt of the turn after it", () => {
    const state = play(said("u1"), running, ended, running, said("u2"));

    expect(kinds(state.entries)).toEqual(["user", "turn", "user", "turn"]);
  });

  test("a subagent's prompt told before one turn is not the prompt of the turn after it", () => {
    const child = (u: SessionUpdate) => update(u, "child");
    const state = play(
      child({ sessionUpdate: "user_message", messageId: "u1", content: [text("u1")] }),
      child({ sessionUpdate: "state_update", state: "running" }),
      child({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }),
      child({ sessionUpdate: "state_update", state: "running" }),
      child({ sessionUpdate: "user_message", messageId: "u2", content: [text("u2")] }),
    );

    expect(kinds(state.subagents.child?.entries ?? [])).toEqual(["user", "turn", "user", "turn"]);
  });

  test("a prompt the history answered without a turn is not the prompt of the next live turn", () => {
    const state = play(
      said("u1"),
      replied("a1"),
      update({ sessionUpdate: "replay_complete" }),
      running,
      said("u2"),
    );

    expect(kinds(state.entries)).toEqual(["user", "agent", "user", "turn"]);
  });

  test("a prompt left unanswered in the history is not the prompt of the next live turn", () => {
    const state = play(
      said("u1"),
      update({ sessionUpdate: "replay_complete" }),
      running,
      said("u2"),
    );

    expect(kinds(state.entries)).toEqual(["user", "user", "turn"]);
  });

  test("a prompt answered without a turn is not the prompt of the turn after it", () => {
    const state = play(said("u1"), replied("a1"), running, said("u2"));

    expect(kinds(state.entries)).toEqual(["user", "agent", "user", "turn"]);
  });

  test("an earlier call finishing is no answer to a prompt told since", () => {
    const call = (status: "in_progress" | "completed") =>
      update({ sessionUpdate: "tool_call_update", toolCallId: "c1", title: "Run", status });
    const state = play(
      running,
      said("u0"),
      call("in_progress"),
      ended,
      said("u1"),
      call("completed"),
      running,
      said("u2"),
    );

    expect(kinds(state.entries)).toEqual(["user", "turn", "tool", "user", "turn", "user"]);
  });

  test("a subagent's prompt left unanswered in the history is not its next live turn's", () => {
    const child = (u: SessionUpdate) => update(u, "child");
    const state = play(
      child({ sessionUpdate: "user_message", messageId: "u1", content: [text("u1")] }),
      update({ sessionUpdate: "replay_complete" }),
      child({ sessionUpdate: "state_update", state: "running" }),
      child({ sessionUpdate: "user_message", messageId: "u2", content: [text("u2")] }),
    );

    expect(kinds(state.subagents.child?.entries ?? [])).toEqual(["user", "user", "turn"]);
  });

  test("what the agent told between the turn's start and its prompt stays before the prompt", () => {
    const state = play(
      running,
      update({ sessionUpdate: "compaction_update", compactionId: "k1", status: "completed" }),
      said("u1"),
    );

    expect(kinds(state.entries)).toEqual(["compaction", "user", "turn"]);
  });
});

describe("prompts", () => {
  const prompt = [text("fix it")];
  const sent: ChatEvent = { type: "prompt-sent", id: "p1", prompt, idempotencyKey: "k1", at: 1000 };
  const queued = {
    id: "p1",
    prompt,
    idempotencyKey: "k1",
    at: 1000,
    error: null,
    sending: false,
    delivery: null,
    asking: false,
  };

  test("a prompt sent waits until the agent inserts it", () => {
    const state = play(sent);

    expect(state.pending).toEqual([{ ...queued, sending: true }]);
    expect(state.entries).toEqual([]);
  });

  test("a prompt sent while nothing runs or waits reads as being sent", () => {
    expect(play(sent).pending[0]?.sending).toBe(true);
  });

  test("a prompt sent while a turn runs is queued", () => {
    expect(play(running, sent).pending[0]?.sending).toBe(false);
  });

  test("a prompt sent while the agent waits on the user is queued", () => {
    const blocked = update({ sessionUpdate: "state_update", state: "requires_action" });

    expect(play(running, blocked, sent).pending[0]?.sending).toBe(false);
  });

  test("a prompt sent behind one not yet taken in is queued", () => {
    const state = play(sent, {
      type: "prompt-sent",
      id: "p2",
      prompt,
      idempotencyKey: "k2",
      at: 1000,
    });

    expect(state.pending.map((p) => p.sending)).toEqual([true, false]);
  });

  test("a prompt that was not taken in does not hold back the next", () => {
    const state = play(
      sent,
      { type: "prompt-failed", id: "p1", error: chatError("boom") },
      { type: "prompt-sent", id: "p2", prompt, idempotencyKey: "k2", at: 1000 },
    );

    expect(state.pending.map((p) => p.sending)).toEqual([false, true]);
  });

  test("a prompt being sent stays as being sent once the turn it starts runs", () => {
    expect(play(sent, running).pending[0]?.sending).toBe(true);
  });

  test("an inserted prompt leaves the waiting list and is shown as sent", () => {
    const state = play(sent, { type: "prompt-inserted", id: "p1", messageId: "u1" });

    expect(state.pending).toEqual([]);
    expect(state.entries).toEqual([
      { kind: "user", id: "u1", content: prompt, at: { time: 1000, agent: false } },
    ]);
  });

  test("the agent's report of the message wins over the prompt as sent", () => {
    const state = play(
      sent,
      update({ sessionUpdate: "user_message", messageId: "u1", content: [text("as recorded")] }),
      { type: "prompt-inserted", id: "p1", messageId: "u1" },
    );

    expect(state.entries).toEqual([{ kind: "user", id: "u1", content: [text("as recorded")] }]);
  });

  test("a prompt the agent did not insert stays, with why", () => {
    const state = play(sent, {
      type: "prompt-failed",
      id: "p1",
      error: chatError("Request cancelled"),
    });

    expect(state.pending).toEqual([{ ...queued, error: chatError("Request cancelled") }]);
  });

  test("sending it again keeps its key and clears the error", () => {
    const state = play(
      sent,
      { type: "prompt-failed", id: "p1", error: chatError("boom") },
      { type: "prompt-sent", id: "p1", prompt, idempotencyKey: "k1", at: 1000 },
    );

    expect(state.pending).toEqual([{ ...queued, sending: true }]);
  });

  test("sending it again while a turn runs queues it", () => {
    const state = play(
      sent,
      { type: "prompt-failed", id: "p1", error: chatError("boom") },
      running,
      {
        type: "prompt-sent",
        id: "p1",
        prompt,
        idempotencyKey: "k1",
        at: 1000,
      },
    );

    expect(state.pending[0]?.sending).toBe(false);
  });

  test("a failed prompt can be dismissed", () => {
    const state = play(
      sent,
      { type: "prompt-failed", id: "p1", error: chatError("boom") },
      {
        type: "prompt-dismissed",
        id: "p1",
      },
    );

    expect(state.pending).toEqual([]);
  });

  test("sending it again keeps the time it was first written", () => {
    const state = play(
      sent,
      { type: "prompt-failed", id: "p1", error: chatError("boom") },
      { type: "prompt-sent", id: "p1", prompt, idempotencyKey: "k1", at: 9000 },
    );

    expect(state.pending[0]?.at).toBe(1000);
  });

  test("a delivery asked for reads as asked, and holds the prompt until the agent side answers", () => {
    const asked = play(running, sent, { type: "prompt-delivery-asked", id: "p1", delivery: "now" });
    const answered = play(
      running,
      sent,
      { type: "prompt-delivery-asked", id: "p1", delivery: "now" },
      { type: "prompt-delivery-answered", id: "p1", delivery: "now" },
    );

    expect(asked.pending[0]).toMatchObject({ delivery: "now", asking: true });
    expect(answered.pending[0]).toMatchObject({ delivery: "now", asking: false });
  });

  test("an answer may put the delivery back as it was", () => {
    const state = play(
      running,
      sent,
      { type: "prompt-delivery-asked", id: "p1", delivery: "later" },
      { type: "prompt-delivery-answered", id: "p1", delivery: null },
    );

    expect(state.pending[0]).toMatchObject({ delivery: null, asking: false });
  });

  test("a prompt queued reads as the delivery it went with; one on its way while nothing ran reads as none", () => {
    const queuedNext = play(running, { ...sent, delivery: "next" } as ChatEvent);
    const onItsWay = play({ ...sent, delivery: "next" } as ChatEvent);

    expect(queuedNext.pending[0]?.delivery).toBe("next");
    expect(onItsWay.pending[0]?.delivery).toBeNull();
  });

  test("the queue the agent side lists sets each prompt's delivery by its key", () => {
    const state = play(
      running,
      sent,
      { type: "prompt-sent", id: "p2", prompt, idempotencyKey: "k2", at: 1000 },
      { type: "queue-changed", queue: [{ idempotencyKey: "k2", delivery: "later" }] },
    );

    expect(state.pending.map((p) => p.delivery)).toEqual([null, "later"]);
  });

  test("a delivery asked for stands over the queue's listing until the agent side answers it", () => {
    const state = play(
      running,
      sent,
      { type: "prompt-delivery-asked", id: "p1", delivery: "now" },
      { type: "queue-changed", queue: [{ idempotencyKey: "k1", delivery: "next" }] },
    );

    expect(state.pending[0]).toMatchObject({ delivery: "now", asking: true });
  });

  test("a prompt being taken back is held until the agent side answers", () => {
    const asked = play(running, sent, { type: "prompt-withdraw-asked", id: "p1" });
    const refused = play(
      running,
      sent,
      { type: "prompt-withdraw-asked", id: "p1" },
      { type: "prompt-withdraw-refused", id: "p1" },
    );

    expect(asked.pending[0]?.asking).toBe(true);
    expect(refused.pending[0]?.asking).toBe(false);
  });
});

describe("the queue", () => {
  const prompt = [text("fix it")];
  const send = (id: string): ChatEvent => ({
    type: "prompt-sent",
    id,
    prompt,
    idempotencyKey: id,
    at: 1000,
  });

  test("holds the prompts sent while the agent works, in the order they were written", () => {
    expect(queued(play(running, send("p1"), send("p2"))).map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  test("leaves out a prompt on its way while nothing ran, which reads as the user's message", () => {
    expect(queued(play(send("p1"), send("p2"))).map((p) => p.id)).toEqual(["p2"]);
  });

  test("keeps a prompt the agent did not take in where it was", () => {
    const state = play(running, send("p1"), send("p2"), {
      type: "prompt-failed",
      id: "p1",
      error: chatError("boom"),
    });

    expect(queued(state).map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  test("lets go of a prompt once the agent takes it in", () => {
    const state = play(running, send("p1"), { type: "prompt-inserted", id: "p1", messageId: "u1" });

    expect(queued(state)).toEqual([]);
  });
});

describe("tool calls", () => {
  test("the first update creates the call with the kind and title the agent gave", () => {
    const state = play(
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "c1",
        title: "`ls -la`",
        kind: "execute",
        status: "pending",
        rawInput: { command: "ls -la" },
      }),
    );

    expect(state.entries[0]).toMatchObject({
      kind: "tool",
      id: "c1",
      title: "`ls -la`",
      toolKind: "execute",
      status: "pending",
      rawInput: { command: "ls -la" },
    });
  });

  test("a call without a kind is of kind other", () => {
    const state = play(update({ sessionUpdate: "tool_call_update", toolCallId: "c1" }));

    expect(state.entries[0]).toMatchObject({ toolKind: "other", status: "pending", title: "" });
  });

  test("an update changes only the fields it carries", () => {
    const state = play(
      update({ sessionUpdate: "tool_call_update", toolCallId: "c1", title: "Read", kind: "read" }),
      update({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" }),
    );

    expect(state.entries[0]).toMatchObject({
      title: "Read",
      toolKind: "read",
      status: "completed",
    });
  });

  test("content chunks append, and a full content list replaces them", () => {
    const chunk = (t: string): SessionUpdate => ({
      sessionUpdate: "tool_call_content_chunk",
      toolCallId: "c1",
      content: { type: "content", content: text(t) },
    });
    const appended = play(update(chunk("a")), update(chunk("b")));
    const replaced = reduce(
      appended,
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "c1",
        content: [{ type: "content", content: text("whole") }],
      }),
    );

    expect((appended.entries[0] as { content: unknown[] }).content).toHaveLength(2);
    expect(replaced.entries[0]).toMatchObject({
      content: [{ type: "content", content: text("whole") }],
    });
  });

  test("a terminal gathers its output, decoded from base64, and exit status", () => {
    const state = play(
      update({ sessionUpdate: "terminal_update", terminalId: "t1", command: "npm test" }),
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "b2sK" }),
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "5a6M5LqGCg==" }),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", exitStatus: { exitCode: 0 } }),
    );

    expect(state.terminals.t1).toEqual({
      id: "t1",
      command: "npm test",
      output: "ok\n完了\n",
      exitStatus: { exitCode: 0 },
    });
  });

  test("a character split across two chunks reads whole once both came", () => {
    const first = play(
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "5A==" }),
    );
    const both = play(
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "5A==" }),
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "uIAK" }),
    );

    expect(first.terminals.t1?.output).toBe("");
    expect(both.terminals.t1?.output).toBe("一\n");
    expect(both.terminals.t1).not.toHaveProperty("undecoded");
  });

  test("bytes of a character never finished read as a replacement character once the terminal exits", () => {
    const exited = play(
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "b2vk" }),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", exitStatus: { exitCode: 0 } }),
    );
    const snapshotted = play(
      update({
        sessionUpdate: "terminal_update",
        terminalId: "t1",
        output: { data: "b2vk" },
        exitStatus: { exitCode: 0 },
      } as SessionUpdate),
    );
    const running = play(
      update({
        sessionUpdate: "terminal_update",
        terminalId: "t1",
        output: { data: "b2vk" },
      } as SessionUpdate),
    );

    expect(exited.terminals.t1?.output).toBe("ok�");
    expect(exited.terminals.t1).not.toHaveProperty("undecoded");
    expect(snapshotted.terminals.t1?.output).toBe("ok�");
    expect(snapshotted.terminals.t1).not.toHaveProperty("undecoded");
    expect(running.terminals.t1?.output).toBe("ok");
  });

  test("a terminal's output snapshot replaces what it held", () => {
    const state = play(
      update({ sessionUpdate: "terminal_output_chunk", terminalId: "t1", data: "b2sK" }),
      update({ sessionUpdate: "terminal_update", terminalId: "t1", output: { data: "ZG9uZQo=" } }),
    );

    expect(state.terminals.t1?.output).toBe("done\n");
  });
});

describe("session facts", () => {
  test("plans are replaced whole by id and removed by id", () => {
    const items = (planId: string, content: string): SessionUpdate => ({
      sessionUpdate: "plan_update",
      plan: { type: "items", planId, entries: [{ content, priority: "high", status: "pending" }] },
    });
    const state = play(
      update(items("p1", "a")),
      update(items("p1", "b")),
      update(items("p2", "c")),
      update({ sessionUpdate: "plan_removed", planId: "p2" }),
      update({ sessionUpdate: "plan_removed", planId: "unknown" }),
    );

    expect(Object.keys(state.plans)).toEqual(["p1"]);
    expect(state.plans.p1).toMatchObject({ entries: [{ content: "b" }] });
  });

  test("commands are not reported until the agent sends a list, an empty one included", () => {
    expect(play().commandsReported).toBe(false);
    const state = play(
      update({ sessionUpdate: "available_commands_update", availableCommands: [] }),
    );
    expect(state.commandsReported).toBe(true);
    expect(state.commands).toEqual([]);
  });

  test("commands, title and context usage follow their updates", () => {
    const state = play(
      update({
        sessionUpdate: "available_commands_update",
        availableCommands: [{ type: "command", name: "init", description: "Set up" }],
      }),
      update({ sessionUpdate: "session_info_update", title: "Fix login" }),
      update({
        sessionUpdate: "usage_update",
        used: 5000,
        size: 200000,
        cost: { amount: 0.12, currency: "USD" },
      }),
      update({ sessionUpdate: "usage_update", used: 6000, size: 200000 }),
    );

    expect(state.commands).toEqual([{ type: "command", name: "init", description: "Set up" }]);
    expect(state.commandsReported).toBe(true);
    expect(state.title).toBe("Fix login");
    // An update without a cost leaves the last one reported.
    expect(state.context).toEqual({
      used: 6000,
      size: 200000,
      cost: { amount: 0.12, currency: "USD" },
    });
  });

  test("a usage value an update omits stays as last reported, and null clears it", () => {
    const usage = (values: object) => update({ sessionUpdate: "usage_update", ...values });
    const cost = { amount: 0.12, currency: "USD" };

    expect(play(usage({ cost })).context).toEqual({ used: null, size: null, cost });
    expect(play(usage({ used: 5000, size: 200000, cost }), usage({ used: 6000 })).context).toEqual({
      used: 6000,
      size: 200000,
      cost,
    });
    expect(
      play(usage({ used: 5000, size: 200000, cost }), usage({ used: null, cost: null })).context,
    ).toEqual({ used: null, size: 200000, cost: null });
  });

  test("a notice is recorded where it came", () => {
    const state = play(
      update({ sessionUpdate: "notice", severity: "warning", title: "Rate limited" }),
    );

    expect(state.entries[0]).toMatchObject({
      kind: "notice",
      severity: "warning",
      title: "Rate limited",
      description: null,
    });
  });

  test("a compaction gathers its summary and follows its status", () => {
    const state = play(
      update({ sessionUpdate: "compaction_update", compactionId: "k1", status: "in_progress" }),
      update({
        sessionUpdate: "compaction_summary_chunk",
        compactionId: "k1",
        content: text("Summary"),
      }),
      update({ sessionUpdate: "compaction_update", compactionId: "k1", status: "completed" }),
    );

    expect(state.entries).toEqual([
      {
        kind: "compaction",
        id: "k1",
        status: "completed",
        summary: [text("Summary")],
        error: null,
      },
    ]);
  });
});

describe("subagents", () => {
  test("an announced subagent is placed where it was announced", () => {
    const state = play(
      update({
        sessionUpdate: "subagent_update",
        sessionId: "child",
        title: "Explore",
        description: "Find the parser",
      }),
    );

    expect(state.entries).toEqual([{ kind: "subagent", id: "child" }]);
    expect(state.subagents.child).toMatchObject({
      title: "Explore",
      description: "Find the parser",
    });
  });

  test("what the subagent's own session does is recorded under it", () => {
    const state = play(
      update({ sessionUpdate: "subagent_update", sessionId: "child", title: "Explore" }),
      update(
        { sessionUpdate: "tool_call_update", toolCallId: "k1", title: "Grep", kind: "search" },
        "child",
      ),
      update(
        { sessionUpdate: "agent_message_chunk", messageId: "m", content: text("Found") },
        "child",
      ),
    );

    expect(kinds(state.entries)).toEqual(["subagent"]);
    expect(kinds(state.subagents.child?.entries ?? [])).toEqual(["tool", "agent"]);
  });

  test("its state follows its own state updates and its parent's mirror of them", () => {
    const mirrored = play(
      update({ sessionUpdate: "subagent_update", sessionId: "child", state: { state: "running" } }),
    );
    const own = reduce(
      mirrored,
      update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }, "child"),
    );

    expect(mirrored.subagents.child?.activity).toBe("running");
    expect(own.subagents.child?.activity).toBe("idle");
    expect(kinds(own.entries)).toEqual(["subagent"]);
  });
});

describe("asks", () => {
  const request = {
    sessionId: SESSION,
    title: "Run rm -rf build?",
    options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
  };

  test("a permission request waits as an open ask until answered", () => {
    const asked = play({ type: "permission-asked", id: "a1", request });
    const answered = reduce(asked, {
      type: "permission-answered",
      id: "a1",
      outcome: { outcome: "selected", optionId: "allow" },
    });

    expect(asked.entries[0]).toMatchObject({ kind: "ask", answer: null });
    expect(answered.entries[0]).toMatchObject({
      answer: { type: "permission", outcome: { outcome: "selected", optionId: "allow" } },
    });
  });

  test("a request about a tool call updates that call", () => {
    const state = play(
      update({ sessionUpdate: "tool_call_update", toolCallId: "c1", title: "Bash" }),
      {
        type: "permission-asked",
        id: "a1",
        request: {
          ...request,
          subject: {
            type: "tool_call",
            toolCall: { toolCallId: "c1", rawInput: { command: "rm -rf build" } },
          },
        },
      },
    );

    expect(state.entries[0]).toMatchObject({ rawInput: { command: "rm -rf build" } });
  });

  test("an elicitation is answered by what the form sent", () => {
    const state = play(
      {
        type: "elicitation-asked",
        id: "e1",
        request: {
          mode: "form",
          sessionId: SESSION,
          message: "Which branch?",
          requestedSchema: { type: "object", properties: { branch: { type: "string" } } },
        },
      },
      {
        type: "elicitation-answered",
        id: "e1",
        response: { action: "accept", content: { branch: "main" } },
      },
    );

    expect(state.entries[0]).toMatchObject({
      answer: { type: "elicitation", response: { action: "accept", content: { branch: "main" } } },
    });
  });
});

test("the reducer never changes the state it was given", () => {
  const before = play(running);
  const snapshot = structuredClone(before);

  reduce(
    before,
    update({ sessionUpdate: "agent_message_chunk", messageId: "m", content: text("x") }),
  );

  expect(before).toEqual(snapshot);
});

describe("thought tallies", () => {
  const tally = (messageId: string, n: number, words = "") =>
    update({
      sessionUpdate: "agent_thought_chunk",
      messageId,
      content: { type: "text", text: words },
      _meta: { acpAdapter: { thinkingTokens: n } },
    } as SessionUpdate);

  test("a thought known only by its count is a tally, counted on its turn", () => {
    const state = play(running, tally("t1", 12, "Thought for 12 tokens."));
    expect(state.entries.find((e) => e.kind === "thought")).toMatchObject({ tally: true });
    expect(lastTurn(state)?.thinkingTokens).toBe(12);
  });

  test("a tally that grows counts once, and tallies of several thoughts add up", () => {
    const state = play(running, tally("t1", 120), tally("t1", 840), tally("t2", 30));
    expect(lastTurn(state)?.thinkingTokens).toBe(870);
  });

  test("the count the turn ends with is the turn's", () => {
    const state = play(
      running,
      tally("t1", 12),
      update({
        sessionUpdate: "state_update",
        state: "idle",
        stopReason: "end_turn",
        _meta: { acpAdapter: { thinkingTokens: 40 } },
      } as SessionUpdate),
    );
    expect(lastTurn(state)).toMatchObject({ outcome: "ended", thinkingTokens: 40 });
  });

  test("a thought with words is no tally", () => {
    const state = play(
      running,
      update({
        sessionUpdate: "agent_thought_chunk",
        messageId: "t1",
        content: text("Let me look."),
      } as SessionUpdate),
    );
    expect(state.entries.find((e) => e.kind === "thought")).not.toHaveProperty("tally");
    expect(lastTurn(state)?.thinkingTokens).toBeNull();
  });
});

describe("a turn's thinking tokens", () => {
  test("come with the usage acp-adapter reports for the turn", () => {
    const state = play(
      running,
      update({
        sessionUpdate: "usage_update",
        used: 100,
        size: 1000,
        _meta: { acpAdapter: { thinkingTokens: 12 } },
      } as SessionUpdate),
    );
    expect(lastTurn(state)?.thinkingTokens).toBe(12);
  });

  test("reported after the turn ended still belong to it", () => {
    const state = play(
      running,
      update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" }),
      update({
        sessionUpdate: "usage_update",
        used: 100,
        size: 1000,
        _meta: { acpAdapter: { thinkingTokens: 30 } },
      } as SessionUpdate),
    );
    expect(lastTurn(state)?.thinkingTokens).toBe(30);
  });
});

describe("the session's settings", () => {
  const options = (currentValue: string) => [
    {
      type: "select" as const,
      configId: "model",
      name: "Model",
      category: "model",
      currentValue,
      options: [
        { value: "opus", name: "Opus" },
        { value: "sonnet", name: "Sonnet" },
      ],
    },
  ];

  test("a session starts with none, and takes the agent's latest config options", () => {
    expect(play().configOptions).toEqual([]);
    const state = play(
      update({ sessionUpdate: "config_option_update", configOptions: options("opus") }),
      update({ sessionUpdate: "config_option_update", configOptions: options("sonnet") }),
    );
    expect(state.configOptions).toEqual(options("sonnet"));
  });

  test("a subagent's config options are not the session's", () => {
    const state = play(
      update({ sessionUpdate: "config_option_update", configOptions: options("opus") }, "sub-1"),
    );
    expect(state.configOptions).toEqual([]);
  });

  test("a change sent waits on the agent, and its answer stands as the options then are", () => {
    const sent = play(
      update({ sessionUpdate: "config_option_update", configOptions: options("opus") }),
      { type: "config-change-sent", configId: "model", value: "sonnet" },
    );
    expect(sent.configChange).toEqual({ configId: "model", value: "sonnet" });
    expect(sent.configOptions).toEqual(options("opus"));

    const answered = reduce(sent, { type: "config-changed", configOptions: options("sonnet") });
    expect(answered.configChange).toBeNull();
    expect(answered.configOptions).toEqual(options("sonnet"));
  });

  test("a change refused leaves the options as they were and says why, until the next change", () => {
    const refused = play(
      update({ sessionUpdate: "config_option_update", configOptions: options("opus") }),
      { type: "config-change-sent", configId: "model", value: "sonnet" },
      { type: "config-change-failed", configId: "model", error: chatError("the model is locked") },
    );
    expect(refused.configChange).toBeNull();
    expect(refused.configOptions).toEqual(options("opus"));
    expect(refused.configError).toEqual({
      configId: "model",
      error: chatError("the model is locked"),
    });

    const again = reduce(refused, { type: "config-change-sent", configId: "model", value: "opus" });
    expect(again.configError).toBeNull();
    expect(reduce(refused, { type: "config-error-dismissed" }).configError).toBeNull();
  });

  test("the agent's own update while a change waits keeps the change waiting", () => {
    const state = play(
      { type: "config-change-sent", configId: "model", value: "sonnet" },
      update({ sessionUpdate: "config_option_update", configOptions: options("opus") }),
    );
    expect(state.configChange).toEqual({ configId: "model", value: "sonnet" });
    expect(state.configOptions).toEqual(options("opus"));
  });
});

describe("waiting for the agent to answer a prompt", () => {
  const prompt = [text("fix it")];
  const sent: ChatEvent = { type: "prompt-sent", id: "p1", prompt, idempotencyKey: "k1", at: 1000 };
  const inserted: ChatEvent = { type: "prompt-inserted", id: "p1", messageId: "u1" };
  const reported = update({ sessionUpdate: "user_message", messageId: "u1", content: prompt });
  const said = update({
    sessionUpdate: "agent_message_chunk",
    messageId: "a1",
    content: text("ok"),
  });
  const idle = update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" });

  test("nothing is awaited before a prompt is sent", () => {
    expect(play().awaiting).toBeNull();
  });

  test("a prompt sent while nothing runs is awaited at once", () => {
    expect(play(sent).awaiting).not.toBeNull();
  });

  test("it stays awaited however the agent takes it in and starts on it", () => {
    expect(play(sent, inserted, reported, running).awaiting).not.toBeNull();
    expect(play(sent, running, reported, inserted).awaiting).not.toBeNull();
    expect(play(sent, reported, inserted, running).awaiting).not.toBeNull();
  });

  test("the agent's first word, thought, tool call or plan ends the wait", () => {
    const thought = update({
      sessionUpdate: "agent_thought_chunk",
      messageId: "t1",
      content: text("hmm"),
    });
    const tool = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "c1",
      title: "Read a.ts",
      kind: "read",
      status: "pending",
    });
    const plan = update({
      sessionUpdate: "plan_update",
      plan: {
        type: "items",
        planId: "p1",
        entries: [{ content: "Read a.ts", priority: "high", status: "pending" }],
      },
    });
    const whole = update({
      sessionUpdate: "agent_message",
      messageId: "a1",
      content: [text("ok")],
    });
    const wholeThought = update({
      sessionUpdate: "agent_thought",
      messageId: "t1",
      content: [text("hmm")],
    });
    for (const answer of [said, thought, whole, wholeThought, tool, plan]) {
      expect(play(sent, running, reported, answer).awaiting).toBeNull();
    }
  });

  test("an answer that comes before the agent confirms taking the prompt in ends the wait for good", () => {
    expect(play(sent, running, reported, said).awaiting).toBeNull();
    expect(play(sent, running, reported, said, idle).awaiting).toBeNull();
    expect(play(sent, running, reported, said, idle, inserted).awaiting).toBeNull();
  });

  test("lines of the session that answer nothing keep it awaited", () => {
    const titled = update({ sessionUpdate: "session_info_update", title: "Fix login" });
    expect(play(sent, running, reported, titled).awaiting).not.toBeNull();
  });

  test("an ask from the agent ends the wait", () => {
    const asked: ChatEvent = {
      type: "permission-asked",
      id: "a1",
      request: {
        sessionId: SESSION,
        title: "Run rm -rf build?",
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      },
    };
    expect(play(sent, running, reported, asked).awaiting).toBeNull();
  });

  test("the turn ending ends the wait, an idle before any turn does not", () => {
    expect(play(sent, running, reported, idle).awaiting).toBeNull();
    expect(play(sent, idle).awaiting).not.toBeNull();
  });

  test("a prompt that fails to send is not awaited, and is again when sent once more", () => {
    const failed: ChatEvent = { type: "prompt-failed", id: "p1", error: chatError("boom") };
    expect(play(sent, failed).awaiting).toBeNull();
    expect(play(sent, failed, sent).awaiting).not.toBeNull();
  });

  test("a later prompt that fails to send leaves the one taken in awaited", () => {
    const second: ChatEvent = {
      type: "prompt-sent",
      id: "p2",
      prompt,
      idempotencyKey: "k2",
      at: 1100,
    };
    const failed: ChatEvent = { type: "prompt-failed", id: "p2", error: chatError("boom") };
    expect(play(sent, inserted, second, failed).awaiting).toBe("p1");
  });

  test("a prompt queued behind the work is awaited once the agent takes it in", () => {
    const queuedState = play(running, sent, said);
    expect(queuedState.awaiting).toBeNull();
    expect(reduce(reduce(queuedState, idle), inserted).awaiting).not.toBeNull();
  });
});

describe("the prompt the agent suggests next", () => {
  const suggest = (...prompts: string[]) =>
    update({
      sessionUpdate: "prompt_suggestions_update",
      suggestions: prompts.map((p) => ({ prompt: [text(p)] })),
    });
  const ended = update({ sessionUpdate: "state_update", state: "idle", stopReason: "end_turn" });

  test("a session starts with no suggestion", () => {
    expect(play().suggestion).toBeNull();
  });

  test("the agent's most likely suggestion is kept", () => {
    const state = play(running, ended, suggest("run the tests", "commit it"));

    expect(state.suggestion).toEqual([text("run the tests")]);
  });

  test("an empty list withdraws the suggestion", () => {
    const state = play(suggest("run the tests"), suggest());

    expect(state.suggestion).toBeNull();
  });

  test("sending a prompt lets the suggestion go", () => {
    const state = play(suggest("run the tests"), {
      type: "prompt-sent",
      id: "p1",
      prompt: [text("something else")],
      idempotencyKey: "k1",
      at: 0,
    });

    expect(state.suggestion).toBeNull();
  });

  test("work starting lets the suggestion go", () => {
    expect(play(suggest("run the tests"), running).suggestion).toBeNull();
  });

  test("a cancel lets the suggestion go", () => {
    expect(play(suggest("run the tests"), { type: "cancel-requested" }).suggestion).toBeNull();
  });

  test("a closed connection lets the suggestion go", () => {
    expect(
      play(suggest("run the tests"), { type: "connection-closed", error: null }).suggestion,
    ).toBeNull();
  });

  test("a subagent's suggestion is not the session's", () => {
    const state = play(
      update(
        {
          sessionUpdate: "prompt_suggestions_update",
          suggestions: [{ prompt: [text("run the tests")] }],
        },
        "sub-1",
      ),
    );

    expect(state.suggestion).toBeNull();
  });

  test("a suggestion is no line of the transcript", () => {
    expect(play(suggest("run the tests")).entries).toEqual([]);
  });
});
