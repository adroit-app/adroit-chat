import { describe, expect, test, vi } from "vitest";
import type {
  CreateElicitationResponse,
  PromptResponse,
  RequestPermissionResponse,
  SessionConfigOption,
  UpdateSessionNotification,
} from "./acp.ts";
import { openAsks } from "./asks.ts";
import type { ChatClient, ChatConnection, DeliveryOutcome, PromptDelivery } from "./connection.ts";
import { ChatController } from "./controller.ts";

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
      { kind: "user", id: "u1", content: [{ type: "text", text: "hello" }] },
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

/** An agent side that holds prompts sent during a turn, and gives back or redelivers them when asked. */
class HoldingWire extends Wire {
  withdrawals: Array<{ key: string; resolve: (withdrawn: boolean) => void }> = [];
  deliveries: Array<{
    key: string;
    delivery: PromptDelivery;
    resolve: (outcome: DeliveryOutcome) => void;
    reject: (e: unknown) => void;
  }> = [];

  withdraw(idempotencyKey: string): Promise<boolean> {
    return new Promise((resolve) => this.withdrawals.push({ key: idempotencyKey, resolve }));
  }

  deliver(idempotencyKey: string, delivery: PromptDelivery): Promise<DeliveryOutcome> {
    return new Promise((resolve, reject) =>
      this.deliveries.push({ key: idempotencyKey, delivery, resolve, reject }),
    );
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

      expect(chat.state.pending[0]).toMatchObject({ delivery: null, asking: false });
    },
  );

  test("a delivery that fails leaves the prompt as it was", async () => {
    const wire = new HoldingWire();
    const { chat, id } = queuedOne(wire);

    void chat.deliver(id, "later");
    wire.deliveries[0]?.reject({ code: -32603, message: "Internal error" });
    await settle();

    expect(chat.state.pending[0]).toMatchObject({ delivery: null, asking: false });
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
