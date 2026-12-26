import { describe, expect, test, vi } from "vitest";
import type {
  CreateElicitationResponse,
  PromptResponse,
  RequestPermissionResponse,
  SessionConfigOption,
  UpdateSessionNotification,
} from "./acp.ts";
import { openAsks } from "./asks.ts";
import { backgroundEnd, backgroundLine, backgroundLines } from "./background.ts";
import type {
  Abilities,
  ChatClient,
  ChatConnection,
  Delivering,
  DeliveryOutcome,
  EarlierHistory,
  PromptDelivery,
  QueuedPrompt,
} from "./connection.ts";
import { ChatController } from "./controller.ts";
import { sessionStatus } from "./status.ts";
import { toolDuration } from "./timing.ts";

/** A connection whose agent side the test plays by hand. */
class Wire implements ChatConnection {
  readonly sessionId = "s1";
  client: ChatClient | null = null;
  prompts: Array<{
    prompt: unknown;
    idempotencyKey: string;
    resolve: (r: PromptResponse) => void;
    reject: (e: unknown) => void;
  }> = [];
  cancels = 0;

  prompt(request: { prompt: never[]; idempotencyKey: string }): Promise<PromptResponse> {
    return new Promise((resolve, reject) => {
      this.prompts.push({ ...request, resolve, reject });
    });
  }

  cancel(): Promise<void> {
    this.cancels++;
    return Promise.resolve();
  }

  connect(client: ChatClient): () => void {
    this.client = client;
    return () => {
      this.client = null;
    };
  }

  update(update: UpdateSessionNotification["update"]): void {
    this.client?.sessionUpdate({ sessionId: this.sessionId, update });
  }
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the controller", () => {
  test("what the agent sends reaches the state, and listeners hear of it", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const heard: number[] = [];
    chat.subscribe((s) => heard.push(s.entries.length));

    wire.update({ sessionUpdate: "state_update", state: "running" });

    expect(chat.state.activity).toBe("running");
    expect(heard).toEqual([1]);
  });

  test("a prompt is sent at once, whatever the agent is doing, with a key of its own", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    wire.update({ sessionUpdate: "state_update", state: "running" });

    chat.send("first");
    chat.send("second");

    expect(wire.prompts).toHaveLength(2);
    expect(wire.prompts[0]?.idempotencyKey).not.toBe(wire.prompts[1]?.idempotencyKey);
    expect(chat.state.pending.map((p) => p.error)).toEqual([null, null]);
  });

  test("a prompt sent while idle reads as being sent until the agent takes it in", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);

    chat.send("hello");
    const before = chat.state.pending.map((p) => p.sending);
    wire.update({ sessionUpdate: "state_update", state: "running" });
    wire.prompts[0]?.resolve({ messageId: "u1" });
    await settle();

    expect(before).toEqual([true]);
    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.filter((e) => e.kind === "user")).toHaveLength(1);
  });

  test("a prompt the agent inserted leaves the waiting list", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);

    chat.send("hello");
    wire.prompts[0]?.resolve({ messageId: "u1" });
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries).toEqual([
      {
        kind: "user",
        id: "u1",
        content: [{ type: "text", text: "hello" }],
        at: { time: expect.any(Number), agent: false },
      },
    ]);
  });

  test("a prompt the agent refused stays with the error, and is retried with the same key", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);

    chat.send("hello");
    wire.prompts[0]?.reject({ code: -32800, message: "Request cancelled" });
    await settle();
    const failed = chat.state.pending[0];
    chat.retry(failed?.id ?? "");

    expect(failed?.error).toEqual({
      summary: "Request cancelled",
      code: -32800,
      message: "Request cancelled",
      data: null,
    });
    expect(wire.prompts[1]?.idempotencyKey).toBe(wire.prompts[0]?.idempotencyKey);
    expect(chat.state.pending[0]?.error).toBeNull();
  });

  test("a prompt the host refused keeps the data that says why", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);

    chat.send("hello");
    wire.prompts[0]?.reject({ code: -32603, message: "Internal error", data: "the agent exited" });
    await settle();

    expect(chat.state.pending[0]?.error).toEqual({
      summary: "the agent exited",
      code: -32603,
      message: "Internal error",
      data: "the agent exited",
    });
  });

  test("cancel asks the agent to stop", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    wire.update({ sessionUpdate: "state_update", state: "running" });

    chat.cancel();

    expect(wire.cancels).toBe(1);
    expect(chat.state.cancelling).toBe(true);
  });

  test("cancel answers the session's open permission requests as cancelled", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const answered = wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
    }) as Promise<RequestPermissionResponse>;

    chat.cancel();

    expect(await answered).toEqual({ outcome: { outcome: "cancelled" } });
    expect(chat.state.entries[0]).toMatchObject({
      answer: { type: "permission", outcome: { outcome: "cancelled" } },
    });
  });

  test("cancel leaves a subagent's permission requests to it", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    void wire.client?.requestPermission({
      sessionId: "s2",
      title: "Run it?",
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
    });

    chat.cancel();

    expect(chat.state.entries.find((e) => e.kind === "ask")).toMatchObject({ answer: null });
  });

  test("a permission request is answered with the option the user chose", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const answered = wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
    }) as Promise<RequestPermissionResponse>;
    const ask = chat.state.entries[0];

    chat.answerPermission(ask?.id ?? "", "yes");

    expect(await answered).toEqual({ outcome: { outcome: "selected", optionId: "yes" } });
    expect(chat.state.entries[0]).toMatchObject({
      answer: { type: "permission", outcome: { outcome: "selected", optionId: "yes" } },
    });
  });

  test("a prompt taken in is timed by when it was, which ends the thought before it", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    wire.update({ sessionUpdate: "state_update", state: "running" });
    wire.update({
      sessionUpdate: "agent_thought_chunk",
      messageId: "th1",
      content: { type: "text", text: "Hmm" },
    });
    chat.send("hello");
    const before = Date.now();

    wire.prompts[0]?.resolve({ messageId: "u1" });
    await settle();
    const thought = chat.state.entries.find((e) => e.kind === "thought");

    expect(thought?.kind === "thought" && thought.times?.endedAt).toBeGreaterThanOrEqual(before);
  });

  test("an ask is timed by when it came, which is when the agent began to wait", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const before = Date.now();

    void wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
    });
    void wire.client?.createElicitation({
      sessionId: "s1",
      mode: "form",
      message: "Which?",
      requestedSchema: { type: "object", properties: {} },
    });
    const times = chat.state.entries.map((e) => (e.kind === "ask" ? e.at : undefined));

    expect(times).toHaveLength(2);
    for (const time of times) expect(time).toBeGreaterThanOrEqual(before);
  });

  test("a permission request the host withdraws closes, answered as ACP answers a cancelled request", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const withdraw = new AbortController();
    const answered = wire.client?.requestPermission(
      {
        sessionId: "s1",
        title: "Run it?",
        options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
      },
      withdraw.signal,
    ) as Promise<RequestPermissionResponse>;
    const ask = chat.state.entries[0];

    withdraw.abort();
    chat.answerPermission(ask?.id ?? "", "yes");

    expect(await answered).toEqual({ outcome: { outcome: "cancelled" } });
    expect(chat.state.entries).toEqual([
      expect.objectContaining({ answer: { type: "withdrawn" } }),
    ]);
    expect(chat.state.entries.filter((e) => e.kind === "user")).toEqual([]);
  });

  test("a form the host withdraws closes, answered with the cancel action", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const withdraw = new AbortController();
    const answered = wire.client?.createElicitation(
      { sessionId: "s1", mode: "form", message: "Which?", requestedSchema: {} } as never,
      withdraw.signal,
    ) as Promise<CreateElicitationResponse>;
    const ask = chat.state.entries[0];

    withdraw.abort();
    chat.answerElicitation(ask?.id ?? "", { action: "accept", content: {} });

    expect(await answered).toEqual({ action: "cancel" });
    expect(chat.state.entries[0]).toMatchObject({ answer: { type: "withdrawn" } });
  });

  test("an ask withdrawn before it reaches the Chat is never shown", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);

    const permission = wire.client?.requestPermission(
      { sessionId: "s1", title: "Run it?", options: [] },
      AbortSignal.abort(),
    ) as Promise<RequestPermissionResponse>;
    const form = wire.client?.createElicitation(
      { sessionId: "s1", mode: "form", message: "Which?", requestedSchema: {} } as never,
      AbortSignal.abort(),
    ) as Promise<CreateElicitationResponse>;

    expect(await permission).toEqual({ outcome: { outcome: "cancelled" } });
    expect(await form).toEqual({ action: "cancel" });
    expect(chat.state.entries).toEqual([]);
  });

  test("a withdrawn ask no longer counts as open, and stop does not answer it again", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const withdraw = new AbortController();
    void wire.client?.requestPermission(
      { sessionId: "s1", title: "Run it?", options: [] },
      withdraw.signal,
    );

    withdraw.abort();
    chat.cancel();

    expect(openAsks(chat.state)).toEqual([]);
    expect(chat.state.entries[0]).toMatchObject({ answer: { type: "withdrawn" } });
  });

  test("withdrawing an ask already answered changes nothing", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const withdraw = new AbortController();
    const answered = wire.client?.requestPermission(
      {
        sessionId: "s1",
        title: "Run it?",
        options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
      },
      withdraw.signal,
    ) as Promise<RequestPermissionResponse>;
    chat.answerPermission(chat.state.entries[0]?.id ?? "", "yes");

    withdraw.abort();

    expect(await answered).toEqual({ outcome: { outcome: "selected", optionId: "yes" } });
    expect(chat.state.entries[0]).toMatchObject({ answer: { type: "permission" } });
  });

  test("a rejection's reason goes with the answer and to the agent as a prompt", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const answered = wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [{ optionId: "no", name: "Reject", kind: "reject_once" }],
    }) as Promise<RequestPermissionResponse>;
    const ask = chat.state.entries[0];

    chat.answerPermission(ask?.id ?? "", "no", "use git clean instead");

    expect(await answered).toEqual({
      outcome: { outcome: "selected", optionId: "no", _meta: { reason: "use git clean instead" } },
    });
    expect(wire.prompts.map((p) => p.prompt)).toEqual([
      [{ type: "text", text: "use git clean instead" }],
    ]);
  });

  test("an elicitation is answered with what the form sent", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const answered = wire.client?.createElicitation({
      mode: "form",
      sessionId: "s1",
      message: "Branch?",
      requestedSchema: { type: "object", properties: {} },
    }) as Promise<CreateElicitationResponse>;

    chat.answerElicitation(chat.state.entries[0]?.id ?? "", { action: "decline" });

    expect(await answered).toEqual({ action: "decline" });
  });

  test("disposing it stops listening to the connection", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);

    chat.dispose();

    expect(wire.client).toBeNull();
  });

  test("disposing it leaves the agent waiting on no ask", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    const permitted = wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
    }) as Promise<RequestPermissionResponse>;
    const elicited = wire.client?.createElicitation({
      mode: "form",
      sessionId: "s1",
      message: "Branch?",
      requestedSchema: { type: "object", properties: {} },
    }) as Promise<CreateElicitationResponse>;

    chat.dispose();

    expect(await permitted).toEqual({ outcome: { outcome: "cancelled" } });
    expect(await elicited).toEqual({ action: "cancel" });
  });
});

describe("the session's settings", () => {
  test("start as the session's response gave them", () => {
    const wire = new Wire();
    const configOptions = [
      {
        type: "select" as const,
        configId: "mode",
        name: "Mode",
        category: "mode",
        currentValue: "plan",
        options: [{ value: "plan", name: "Plan" }],
      },
    ];
    Object.assign(wire, { configOptions });
    expect(new ChatController(wire).state.configOptions).toEqual(configOptions);
    expect(new ChatController(new Wire()).state.configOptions).toEqual([]);
  });
});

describe("when the connection closes", () => {
  test("a subagent's work ends too, even when the session itself is idle", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    wire.client?.sessionUpdate({
      sessionId: "child",
      update: { sessionUpdate: "state_update", state: "running" },
    } as never);
    expect(chat.state.subagents.child?.activity).toBe("running");

    wire.client?.closed?.(null);

    expect(chat.state.subagents.child?.activity).toBe("idle");
    expect(chat.state.subagents.child?.entries.findLast((e) => e.kind === "turn")).toMatchObject({
      outcome: "failed",
    });
  });

  test("a prompt the agent took in but never started on is no longer awaited", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    chat.send("hello");
    wire.update({
      sessionUpdate: "user_message",
      messageId: "u1",
      content: [{ type: "text", text: "hello" }],
    });
    wire.prompts[0]?.resolve({ messageId: "u1" });
    expect(chat.state.awaiting).not.toBeNull();

    wire.client?.closed?.(null);

    expect(chat.state.awaiting).toBeNull();
  });

  test("a queued prompt confirmed taken in after the connection closed is not awaited", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    wire.update({ sessionUpdate: "state_update", state: "running" });
    chat.send("next");

    wire.client?.closed?.(null);
    wire.prompts[0]?.resolve({ messageId: "u1" });
    await Promise.resolve();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.awaiting).toBeNull();
  });

  test("the work running ends as failed, and what the agent asked is let go", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    wire.update({ sessionUpdate: "state_update", state: "running" });
    const answered = wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run ls?",
      options: [{ optionId: "once", name: "Allow", kind: "allow_once" }],
    } as never);
    expect(chat.state.entries.filter((e) => e.kind === "ask" && e.answer === null)).toHaveLength(1);

    wire.client?.closed?.("exited with 1");

    expect(await answered).toEqual({ outcome: { outcome: "cancelled" } });
    expect(chat.state.activity).toBe("idle");
    expect(chat.state.entries.filter((e) => e.kind === "ask" && e.answer === null)).toHaveLength(0);
    const turn = chat.state.entries.findLast((e) => e.kind === "turn");
    expect(turn).toMatchObject({
      outcome: "failed",
      error: { summary: "exited with 1", code: -32603 },
    });
  });

  describe("with work still running apart from the turn", () => {
    const working = (over: object = {}) => ({
      sessionUpdate: "state_update",
      state: "running",
      ...over,
    });
    const idle = (background: object[]) => ({
      sessionUpdate: "state_update",
      state: "idle",
      stopReason: "end_turn",
      background,
    });
    const shell = { sessionUpdate: "terminal_update", terminalId: "t1", command: "just ci" };
    const listedShell = { type: "terminal", terminalId: "t1" };

    /** A Chat told `updates`, whose connection then closed. */
    function closedAfter(...updates: object[]): { chat: ChatController; wire: Wire } {
      const wire = new Wire();
      const chat = new ChatController(wire);
      for (const update of updates) wire.update(update as never);
      wire.client?.closed?.(null);
      return { chat, wire };
    }

    test.each([
      ["a shell", listedShell],
      ["a task", { type: "_acp-adapter/task", taskId: "k1", description: "Watch the deploy" }],
      ["work the agent cannot name", { type: "_acp-adapter/unreported-work" }],
      ["a tool call", { type: "tool_call", toolCallId: "c1" }],
      ["a subagent the Chat never heard of", { type: "subagent", sessionId: "unseen" }],
    ])("%s listed in the background is neither shown nor counted", (_, listed) => {
      const { chat } = closedAfter(working(), shell, idle([listed]));

      expect(backgroundLines(chat.state, Date.now())).toEqual([]);
      expect(sessionStatus(chat.state).background).toBe(0);
    });

    test.each([
      ["after the turn", [working(), shell, idle([listedShell])]],
      ["during the turn", [working(), shell, working({ background: [listedShell] })]],
      [
        "in a replay",
        [working(), shell, idle([listedShell]), { sessionUpdate: "replay_complete" }],
      ],
    ])("a shell cut off %s ended, not finished, with no time made up", (_, updates) => {
      const { chat } = closedAfter(...updates);

      const work = { type: "terminal", id: "t1" } as const;
      expect(backgroundLine(chat.state, work, Date.now() + 60_000)).toMatchObject({
        state: "ended",
        doing: null,
        elapsed: null,
      });
      const ends = chat.state.entries.filter((e) => e.kind === "background-end");
      expect(ends.map((e) => backgroundEnd(chat.state, e))).toEqual([
        { name: "just ci", state: "ended", elapsed: null, endedAt: null },
      ]);
    });

    test("a shell that had exited keeps how it ended", () => {
      const { chat } = closedAfter(working(), shell, { ...shell, exitStatus: { exitCode: 0 } });

      expect(backgroundLine(chat.state, { type: "terminal", id: "t1" }, 0)?.state).toBe("done");
    });

    test("a subagent announced at work, with no turn of its own, ended rather than finished", () => {
      const { chat } = closedAfter(
        working(),
        {
          sessionUpdate: "subagent_update",
          sessionId: "child",
          state: { state: "running" },
          _meta: { acpAdapter: { startedAt: 1_000 } },
        },
        idle([{ type: "subagent", sessionId: "child" }]),
      );

      expect(backgroundLine(chat.state, { type: "subagent", id: "child" }, 9_000)).toMatchObject({
        state: "ended",
        elapsed: null,
      });
    });

    test("a subagent that had finished stays finished", () => {
      const wire = new Wire();
      const chat = new ChatController(wire);
      const child = (update: object) =>
        wire.client?.sessionUpdate({ sessionId: "child", update } as never);
      child(working());
      child(idle([]));

      wire.client?.closed?.(null);

      expect(backgroundLine(chat.state, { type: "subagent", id: "child" }, 0)?.state).toBe("done");
    });

    test("a tool call not over is cancelled, counts no time, and one over stays as it was", () => {
      const call = (toolCallId: string, status: string) => ({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status,
        _meta: { acpAdapter: { startedAt: 1_000 } },
      });
      const { chat } = closedAfter(
        working(),
        call("c1", "in_progress"),
        call("c2", "pending"),
        call("c3", "completed"),
      );

      const tools = chat.state.entries.filter((e) => e.kind === "tool");
      expect(tools.map((t) => t.status)).toEqual(["cancelled", "cancelled", "completed"]);
      expect(tools.map((t) => toolDuration(t, 9_000))).toEqual([null, null, null]);
    });

    test("a compaction under way failed", () => {
      const { chat } = closedAfter(working(), {
        sessionUpdate: "compaction_update",
        compactionId: "x",
        status: "in_progress",
      });

      expect(chat.state.entries.find((e) => e.kind === "compaction")).toMatchObject({
        status: "failed",
      });
    });

    test("a plan has no item under way, and keeps those done", () => {
      const item = (status: string) => ({ content: status, priority: "medium", status });
      const { chat } = closedAfter(working(), {
        sessionUpdate: "plan_update",
        plan: {
          type: "items",
          planId: "p",
          entries: [item("completed"), item("in_progress"), item("pending")],
        },
      });

      expect(chat.state.plans.p).toMatchObject({
        entries: [{ status: "completed" }, { status: "pending" }, { status: "pending" }],
      });
    });

    test("closing again after updates held back ends what they told, and nothing twice", () => {
      const { chat, wire } = closedAfter(working(), shell, idle([listedShell]));

      wire.client?.closed?.(null);
      expect(chat.state.entries.filter((e) => e.kind === "background-end")).toHaveLength(1);

      wire.update({ ...shell, terminalId: "t2" } as never);
      wire.update(idle([{ type: "terminal", terminalId: "t2" }]) as never);
      wire.client?.closed?.(null);

      expect(sessionStatus(chat.state).background).toBe(0);
      const ends = chat.state.entries.filter((e) => e.kind === "background-end");
      expect(ends.map((e) => e.work.id)).toEqual(["t1", "t2"]);
      expect(new Set(ends.map((e) => e.id)).size).toBe(2);
    });
  });
});

describe("changing a setting", () => {
  const model = (currentValue: string): SessionConfigOption => ({
    type: "select",
    configId: "model",
    name: "Model",
    category: "model",
    currentValue,
    options: [
      { value: "opus", name: "Opus" },
      { value: "sonnet", name: "Sonnet" },
    ],
  });

  /** A wire whose agent answers each change when the test says. */
  function configurable() {
    const changes: Array<{
      configId: string;
      value: string | boolean;
      resolve: (options: SessionConfigOption[]) => void;
      reject: (error: unknown) => void;
    }> = [];
    const wire = Object.assign(new Wire(), {
      configOptions: [model("opus")],
      setConfigOption: (configId: string, value: string | boolean) =>
        new Promise<SessionConfigOption[]>((resolve, reject) =>
          changes.push({ configId, value, resolve, reject }),
        ),
    });
    return { wire, changes, chat: new ChatController(wire) };
  }

  test("sends the change, waits on it, and takes the options the agent answers with", async () => {
    const { changes, chat } = configurable();

    chat.setConfigOption("model", "sonnet");

    expect(changes.map((c) => [c.configId, c.value])).toEqual([["model", "sonnet"]]);
    expect(chat.state.configChange).toEqual({ configId: "model", value: "sonnet" });
    changes[0]?.resolve([model("sonnet")]);
    await settle();
    expect(chat.state.configChange).toBeNull();
    expect(chat.state.configOptions).toEqual([model("sonnet")]);
  });

  test("a change refused leaves the setting as it was, with the agent's reason", async () => {
    const { changes, chat } = configurable();

    chat.setConfigOption("model", "sonnet");
    changes[0]?.reject({ code: -32602, message: "the model is locked" });
    await settle();

    expect(chat.state.configChange).toBeNull();
    expect(chat.state.configOptions).toEqual([model("opus")]);
    expect(chat.state.configError).toMatchObject({
      configId: "model",
      error: { summary: "the model is locked", code: -32602 },
    });
    chat.dismissConfigError();
    expect(chat.state.configError).toBeNull();
  });

  test("goes one change at a time, and to the value it already has not at all", () => {
    const { changes, chat } = configurable();

    chat.setConfigOption("model", "opus");
    chat.setConfigOption("model", "sonnet");
    chat.setConfigOption("model", "opus");

    expect(changes.map((c) => c.value)).toEqual(["sonnet"]);
  });

  test("goes while a turn runs, as the agent decides when it takes effect", () => {
    const { wire, changes, chat } = configurable();
    wire.update({ sessionUpdate: "state_update", state: "running" });

    chat.setConfigOption("model", "sonnet");

    expect(changes).toHaveLength(1);
  });

  test("a connection that cannot change settings is sent nothing", () => {
    const chat = new ChatController(new Wire());
    expect(chat.canSetConfigOption).toBe(false);
    chat.setConfigOption("model", "sonnet");
    expect(chat.state.configChange).toBeNull();
    expect(configurable().chat.canSetConfigOption).toBe(true);
  });
});

/** Claude Code's deliveries, as acp-adapter says them. */
const CLAUDE: Delivering = { now: "now", next: "next", recall: true };
/** Codex's: it takes a prompt into the turn, and takes one sent now as one sent next. */
const CODEX: Delivering = { now: "next", next: "next", recall: false };
/** Any other agent's: every prompt sent during a turn waits for it to end. */
const HOLD: Delivering = { now: "later", next: "later", recall: false };

/** An agent side that holds prompts sent during a turn, and gives back or redelivers them when asked. */
class HoldingWire extends Wire {
  readonly abilities: Abilities;
  withdrawals: Array<{ key: string; resolve: (withdrawn: boolean) => void }> = [];
  deliveries: Array<{
    key: string;
    delivery: PromptDelivery;
    resolve: (outcome: DeliveryOutcome) => void;
    reject: (e: unknown) => void;
  }> = [];

  constructor(delivery: Delivering = CLAUDE) {
    super();
    this.abilities = { withdraw: true, delivery };
  }

  withdraw(idempotencyKey: string): Promise<boolean> {
    return new Promise((resolve) => this.withdrawals.push({ key: idempotencyKey, resolve }));
  }

  deliver(idempotencyKey: string, delivery: PromptDelivery): Promise<DeliveryOutcome> {
    return new Promise((resolve, reject) =>
      this.deliveries.push({ key: idempotencyKey, delivery, resolve, reject }),
    );
  }

  queue(queue: QueuedPrompt[]): void {
    this.client?.queueChanged?.(queue);
  }
}

describe("a queued prompt", () => {
  function queuedOne(wire: Wire = new HoldingWire()) {
    const chat = new ChatController(wire);
    wire.update({ sessionUpdate: "state_update", state: "running" });
    chat.send("later, please");
    const id = chat.state.pending[0]?.id ?? "";
    return { chat, id };
  }

  test("keeps the time it was written", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T09:00:00Z") });
    try {
      const { chat } = queuedOne();

      expect(chat.state.pending[0]?.at).toBe(Date.parse("2026-12-01T09:00:00Z"));
    } finally {
      vi.useRealTimers();
    }
  });

  test("taken back, leaves the queue once the agent side gave it back", async () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    const taken = chat.withdraw(id);
    expect(chat.state.pending[0]?.asking).toBe(true);
    wire.withdrawals[0]?.resolve(true);

    expect(await taken).toBe(true);
    expect(chat.state.pending).toEqual([]);
  });

  test("one the agent side would not give back stays, free to be pressed again", async () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    const taken = chat.withdraw(id);
    wire.withdrawals[0]?.resolve(false);

    expect(await taken).toBe(false);
    expect(chat.state.pending[0]?.asking).toBe(false);
  });

  test("a connection that cannot take prompts back is asked nothing", async () => {
    const { chat, id } = queuedOne(new Wire());

    expect(await chat.withdraw(id)).toBe(false);
    expect(chat.state.pending[0]?.asking).toBe(false);
  });

  test("sent now, asks the agent side under its key and reads as going at once", async () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    void chat.deliver(id, "now");
    expect(wire.deliveries.map((d) => [d.key, d.delivery])).toEqual([
      [wire.prompts[0]?.idempotencyKey, "now"],
    ]);
    expect(chat.state.pending[0]).toMatchObject({ delivery: "now", asking: true });
    wire.deliveries[0]?.resolve("changed");
    await settle();

    expect(chat.state.pending[0]).toMatchObject({ delivery: "now", asking: false });
  });

  test("held until the turn ends, reads so once the agent side changed it", async () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    void chat.deliver(id, "later");
    wire.deliveries[0]?.resolve("changed");
    await settle();

    expect(chat.state.pending[0]).toMatchObject({ delivery: "later", asking: false });
  });

  test.each(["kept", "absent"] as const)(
    "a delivery the agent side answers %s leaves the prompt as it was",
    async (outcome) => {
      const wire = new HoldingWire();
      const { chat, id } = queuedOne(wire);

      void chat.deliver(id, "now");
      wire.deliveries[0]?.resolve(outcome);
      await settle();

      expect(chat.state.pending[0]).toMatchObject({ delivery: "next", asking: false });
    },
  );

  test("a delivery that fails leaves the prompt as it was", async () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    void chat.deliver(id, "later");
    wire.deliveries[0]?.reject({ code: -32603, message: "Internal error" });
    await settle();

    expect(chat.state.pending[0]).toMatchObject({ delivery: "next", asking: false });
  });

  test("goes to be taken into the work under way, whatever the agent side does with that", () => {
    const plain = new Wire();
    queuedOne(plain);
    const holding = new HoldingWire();
    queuedOne(holding);

    expect(plain.prompts[0]).toMatchObject({ delivery: "next" });
    expect(holding.prompts[0]).toMatchObject({ delivery: "next" });
  });

  test.each([
    ["Claude Code", CLAUDE, "next"],
    ["Codex", CODEX, "next"],
    ["any other agent", HOLD, "later"],
  ] as const)("on %s, reads as the agent honours a prompt sent next", (_, delivering, reads) => {
    const { chat } = queuedOne(new HoldingWire(delivering));

    expect(chat.state.pending[0]?.delivery).toBe(reads);
  });

  test("on a connection that does not deliver per prompt, reads as no delivery", () => {
    const { chat } = queuedOne(new Wire());

    expect(chat.state.pending[0]?.delivery).toBeNull();
  });

  test("follows the delivery the agent side lists it with", () => {
    const wire = new HoldingWire();
    const { chat } = queuedOne(wire);

    wire.queue([{ idempotencyKey: wire.prompts[0]?.idempotencyKey ?? "", delivery: "later" }]);

    expect(chat.state.pending[0]?.delivery).toBe("later");
  });

  test("sent now to an agent that takes it as next, reads as next", async () => {
    const wire = new HoldingWire(CODEX);
    const { chat, id } = queuedOne(wire);

    void chat.deliver(id, "now");
    wire.deliveries[0]?.resolve("changed");
    await settle();

    expect(chat.state.pending[0]).toMatchObject({ delivery: "next", asking: false });
  });

  test("a press while another waits on the agent side is not passed on, so nothing goes twice", () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    void chat.deliver(id, "now");
    void chat.deliver(id, "now");
    void chat.withdraw(id);

    expect(wire.deliveries).toHaveLength(1);
    expect(wire.withdrawals).toHaveLength(0);
  });

  test("a connection that does not deliver per prompt is asked nothing", async () => {
    const { chat, id } = queuedOne(new Wire());

    await chat.deliver(id, "now");

    expect(chat.state.pending[0]).toMatchObject({ delivery: null, asking: false });
  });
});

describe("the controller's closed signal", () => {
  test("is aborted once the connection closes, to stop what waits on the session", () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    expect(chat.closed.aborted).toBe(false);
    wire.client?.closed?.(null);
    expect(chat.closed.aborted).toBe(true);
  });

  test("is aborted once the controller is let go of", () => {
    const chat = new ChatController(new Wire());
    chat.dispose();
    expect(chat.closed.aborted).toBe(true);
  });
});

describe("a prompt's context", () => {
  const AUTH_REQUIRED = -32000;

  /** A wire whose agent says whether it is given a prompt's context. */
  function wired(context: boolean) {
    const wire = new Wire();
    Object.assign(wire, { abilities: { context } });
    const chat = new ChatController(wire);
    const asked: unknown[] = [];
    chat.promptContext = (prompt) => {
      asked.push(prompt);
      return ["The timeline is empty: record your plan there."];
    };
    return { wire, chat, asked };
  }

  const contextOf = (wire: Wire, i: number) =>
    (wire.prompts[i] as { context?: readonly string[] } | undefined)?.context;

  test("goes with each prompt, as the host gives it for that prompt, when the agent is given context", () => {
    const { wire, chat, asked } = wired(true);

    chat.send("hello");

    expect(asked).toEqual([[{ type: "text", text: "hello" }]]);
    expect(contextOf(wire, 0)).toEqual(["The timeline is empty: record your plan there."]);
  });

  test("is not asked for, and none is sent, when the agent is not given context", () => {
    const { wire, chat, asked } = wired(false);

    chat.send("hello");

    expect(asked).toEqual([]);
    expect(contextOf(wire, 0)).toBeUndefined();
  });

  test("none is sent when the host gives none", () => {
    const wire = new Wire();
    Object.assign(wire, { abilities: { context: true } });
    const chat = new ChatController(wire);

    chat.send("hello");

    expect(contextOf(wire, 0)).toBeUndefined();
  });

  test("an empty list sends none", () => {
    const { wire, chat } = wired(true);
    chat.promptContext = () => [];

    chat.send("hello");

    expect(contextOf(wire, 0)).toBeUndefined();
  });

  test("is never the user's message", async () => {
    const { wire, chat } = wired(true);

    chat.send("hello");
    wire.prompts[0]?.resolve({ messageId: "u1" });
    await settle();

    expect(chat.state.entries).toMatchObject([
      { kind: "user", content: [{ type: "text", text: "hello" }] },
    ]);
  });

  test("a prompt sent again carries the context it was first sent with", async () => {
    const { wire, chat, asked } = wired(true);
    chat.send("hello");
    wire.prompts[0]?.reject({ code: -32603, message: "Internal error" });
    await settle();
    chat.promptContext = () => ["Something else."];

    chat.retry(chat.state.pending[0]?.id ?? "");

    expect(asked).toHaveLength(1);
    expect(contextOf(wire, 1)).toEqual(["The timeline is empty: record your plan there."]);
  });

  test("a prompt sent again carries its context as it was given, whatever the host changes in it since", async () => {
    const { wire, chat } = wired(true);
    const given = ["original"];
    chat.promptContext = () => given;
    chat.send("hello");
    wire.prompts[0]?.reject({ code: -32603, message: "Internal error" });
    await settle();
    given[0] = "changed";

    chat.retry(chat.state.pending[0]?.id ?? "");

    expect(contextOf(wire, 1)).toEqual(["original"]);
  });

  test("a prompt sent again once signed in carries the context it was first sent with", async () => {
    const { wire, chat } = wired(true);
    chat.send("hello");
    wire.prompts[0]?.reject({ code: AUTH_REQUIRED, message: "Authentication required" });
    await settle();
    chat.signedIn();
    chat.promptContext = () => ["Something else."];

    chat.retrySignedOut();

    expect(contextOf(wire, 1)).toEqual(["The timeline is empty: record your plan there."]);
  });
});

/** A connection that tells the session's earlier history a page at a time, as the test answers each ask. */
class Paged extends Wire {
  asks: Array<{
    resolve: (page: EarlierHistory) => void;
    reject: (e: unknown) => void;
  }> = [];

  earlier(): Promise<EarlierHistory> {
    return new Promise((resolve, reject) => this.asks.push({ resolve, reject }));
  }
}

const chunk = (messageId: string, t: string): UpdateSessionNotification => ({
  sessionId: "s1",
  update: { sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text: t } },
});

describe("the earlier history", () => {
  test("is not asked of a connection that cannot tell it", async () => {
    const chat = new ChatController(new Wire());

    await chat.loadEarlier();

    expect(chat.state.earlier).toBeNull();
  });

  test("is told above what was told already, and says whether more is left", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    wire.update(chunk("a2", "Later.").update);
    expect(chat.state.earlier).toEqual({ status: "more" });

    const loaded = chat.loadEarlier();
    expect(chat.state.earlier).toEqual({ status: "loading" });
    wire.asks[0]?.resolve({ updates: [chunk("a1", "Sooner.")], more: true });
    await loaded;

    expect(chat.state.entries.map((e) => e.id)).toEqual(["a1", "a2"]);
    expect(chat.state.earlier).toEqual({ status: "more" });
  });

  test("is asked once at a time", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);

    void chat.loadEarlier();
    void chat.loadEarlier();

    expect(wire.asks).toHaveLength(1);
  });

  test("is asked no more once its start is reached", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    const loaded = chat.loadEarlier();
    wire.asks[0]?.resolve({ updates: [chunk("a1", "First.")], more: false });
    await loaded;

    await chat.loadEarlier();

    expect(chat.state.earlier).toEqual({ status: "start" });
    expect(wire.asks).toHaveLength(1);
  });

  test("walks further back with each page", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    wire.update(chunk("a3", "Third.").update);

    const first = chat.loadEarlier();
    wire.asks[0]?.resolve({ updates: [chunk("a2", "Second.")], more: true });
    await first;
    const second = chat.loadEarlier();
    wire.asks[1]?.resolve({ updates: [chunk("a1", "First.")], more: false });
    await second;

    expect(chat.state.entries.map((e) => e.id)).toEqual(["a1", "a2", "a3"]);
  });

  test("keeps what came while it was asked for", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    const loaded = chat.loadEarlier();
    wire.update(chunk("a2", "Meanwhile.").update);

    wire.asks[0]?.resolve({ updates: [chunk("a1", "Before.")], more: true });
    await loaded;

    expect(chat.state.entries.map((e) => e.id)).toEqual(["a1", "a2"]);
  });

  test("that failed says why, and is asked again on the next try", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    wire.update(chunk("a2", "Later.").update);

    const failed = chat.loadEarlier();
    wire.asks[0]?.reject({ code: -32603, message: "The log is gone" });
    await failed;
    expect(chat.state.earlier).toMatchObject({
      status: "failed",
      error: { message: "The log is gone" },
    });
    expect(chat.state.entries.map((e) => e.id)).toEqual(["a2"]);

    const again = chat.loadEarlier();
    wire.asks[1]?.resolve({ updates: [], more: false });
    await again;
    expect(chat.state.earlier).toEqual({ status: "start" });
  });

  test("leaves an ask open before it answerable after", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    const answered = wire.client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
    }) as Promise<RequestPermissionResponse>;
    const loaded = chat.loadEarlier();
    wire.asks[0]?.resolve({ updates: [chunk("a1", "Before.")], more: false });
    await loaded;

    const ask = openAsks(chat.state)[0];
    chat.answerPermission(ask?.id ?? "", "yes");

    expect(await answered).toEqual({ outcome: { outcome: "selected", optionId: "yes" } });
    expect(chat.state.entries.map((e) => e.kind)).toEqual(["agent", "ask"]);
  });

  test("tells listeners of each change", async () => {
    const wire = new Paged();
    const chat = new ChatController(wire);
    const heard: string[] = [];
    chat.subscribe((s) => heard.push(s.earlier?.status ?? "none"));

    const loaded = chat.loadEarlier();
    wire.asks[0]?.resolve({ updates: [], more: false });
    await loaded;

    expect(heard).toEqual(["loading", "start"]);
  });
});
