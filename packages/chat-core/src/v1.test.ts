import { describe, expect, test } from "vitest";
import type { V1 } from "./acp.ts";
import { sessionSettings } from "./config.ts";
import { ChatController } from "./controller.ts";
import { lastTurn } from "./reduce.ts";
import { textOf } from "./text.ts";
import type { Delivering, PromptDelivery } from "./connection.ts";
import { fromV1, type V1Client, type V1Connection } from "./v1.ts";

type Sent = {
  prompt: V1.ContentBlock[];
  meta: Record<string, unknown> | undefined;
  resolve: (r: V1.PromptResponse) => void;
};

/** A v1 agent side the test plays by hand, with or without acp-adapter's queue. */
class V1Wire implements V1Connection {
  readonly sessionId = "s1";
  client: V1Client | null = null;
  sent: Sent[] = [];
  cancels = 0;
  removed: string[] = [];
  /** What `remove` answers; at once, removed, unless a test holds the answer. */
  removal: Promise<boolean> = Promise.resolve(true);
  delivered: Array<[string, PromptDelivery]> = [];
  queue?: V1Connection["queue"];
  delivery?: Delivering;

  constructor(withQueue: boolean, delivery?: Delivering) {
    if (withQueue) {
      this.queue = {
        remove: async (promptId) => {
          this.removed.push(promptId);
          return this.removal;
        },
        deliver: async (promptId, delivery) => {
          this.delivered.push([promptId, delivery]);
          return "changed";
        },
      };
    }
    if (delivery) this.delivery = delivery;
  }

  listed(...prompts: Array<[string, string, PromptDelivery]>): void {
    this.client?.queueChanged(
      prompts.map(([promptId, text, delivery]) => ({
        promptId,
        prompt: [{ type: "text", text }],
        delivery,
      })),
    );
  }

  prompt(request: { prompt: V1.ContentBlock[]; _meta?: Record<string, unknown> }) {
    return new Promise<V1.PromptResponse>((resolve) =>
      this.sent.push({ prompt: request.prompt, meta: request._meta, resolve }),
    );
  }

  async cancel(): Promise<void> {
    this.cancels++;
  }

  connect(client: V1Client): () => void {
    this.client = client;
    return () => {
      this.client = null;
    };
  }

  update(update: V1.SessionUpdate, sessionId = this.sessionId): void {
    this.client?.sessionUpdate({ sessionId, update });
  }
}

const settle = () => new Promise((r) => setTimeout(r, 0));

const CLAUDE: Delivering = { now: "now", next: "next", recall: true };

function setup(withQueue = true, delivery: Delivering | null = CLAUDE) {
  const wire = new V1Wire(withQueue, delivery ?? undefined);
  const chat = new ChatController(fromV1(wire));
  return { wire, chat };
}

describe("a v1 turn", () => {
  test("a prompt sent while idle starts a turn and shows the user's message at once", async () => {
    const { wire, chat } = setup();

    chat.send("hello");
    await settle();

    expect(wire.sent).toHaveLength(1);
    expect(chat.state.activity).toBe("running");
    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.map((e) => e.kind)).toEqual(["user", "turn"]);
  });

  test("the prompt's response ends the turn with its stop reason and usage", async () => {
    const { wire, chat } = setup();
    chat.send("hello");
    await settle();

    wire.sent[0]?.resolve({
      stopReason: "end_turn",
      usage: { inputTokens: 5, outputTokens: 6, totalTokens: 11 },
    });
    await settle();

    expect(chat.state.activity).toBe("idle");
    expect(chat.state.entries[1]).toMatchObject({
      kind: "turn",
      outcome: "ended",
      usage: { inputTokens: 5 },
    });
  });

  test("a prompt the agent rejects fails its turn with the error", async () => {
    const wire = new V1Wire(false);
    wire.prompt = () => Promise.reject({ code: -32603, message: "Internal error" });
    const chat = new ChatController(fromV1(wire));

    chat.send("hello");
    await settle();

    expect(chat.state.entries[1]).toMatchObject({
      outcome: "failed",
      error: { summary: "Internal error", code: -32603 },
    });
  });

  test("a prompt the agent rejects with a reason fails its turn with the whole error", async () => {
    const wire = new V1Wire(false);
    const data = { method: "session/prompt", reason: "the responder was dropped" };
    wire.prompt = () => Promise.reject({ code: -32603, message: "Internal error", data });
    const chat = new ChatController(fromV1(wire));

    chat.send("hello");
    await settle();

    expect(lastTurn(chat.state)?.error).toEqual({
      summary: "the responder was dropped",
      code: -32603,
      message: "Internal error",
      data,
    });
  });
});

describe("v1 updates", () => {
  test("chunks without a message id read as one message until something else comes", async () => {
    const { wire, chat } = setup();
    const say = (text: string): V1.SessionUpdate => ({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text },
    });

    wire.update(say("Hello, "));
    wire.update(say("world"));
    wire.update({ sessionUpdate: "tool_call", toolCallId: "c1", title: "Read", kind: "read" });
    wire.update(say("Done"));

    const messages = chat.state.entries.filter((e) => e.kind === "agent");
    expect(messages.map((m) => m.kind === "agent" && textOf(m.content))).toEqual([
      "Hello, world",
      "Done",
    ]);
  });

  test("an edit's text before and after becomes a patch", () => {
    const { wire, chat } = setup();

    wire.update({
      sessionUpdate: "tool_call",
      toolCallId: "c1",
      title: "Edit a.ts",
      kind: "edit",
      content: [{ type: "diff", path: "/r/a.ts", oldText: "a\nb\n", newText: "a\nB\n" }],
    });

    expect(chat.state.entries[0]).toMatchObject({
      kind: "tool",
      content: [
        {
          type: "diff",
          changes: [{ operation: "modify", path: "/r/a.ts" }],
          patch: { format: "git_patch", text: "@@ -1,2 +1,2 @@\n a\n-b\n+B" },
        },
      ],
    });
  });

  test("the plan becomes the session's one plan", () => {
    const { wire, chat } = setup();

    wire.update({
      sessionUpdate: "plan",
      entries: [{ content: "a", priority: "high", status: "pending" }],
    });

    expect(Object.values(chat.state.plans)).toMatchObject([
      { type: "items", entries: [{ content: "a" }] },
    ]);
  });

  test("commands keep their names and descriptions", () => {
    const { wire, chat } = setup();

    wire.update({
      sessionUpdate: "available_commands_update",
      availableCommands: [{ name: "init", description: "Set up" }],
    });

    expect(chat.state.commands).toMatchObject([{ name: "init", description: "Set up" }]);
  });

  test("the prompt the agent suggests next is the session's suggestion", () => {
    const { wire, chat } = setup();

    wire.update({
      sessionUpdate: "prompt_suggestions_update",
      suggestions: [{ prompt: [{ type: "text", text: "run the tests" }] }],
    });

    expect(chat.state.suggestion).toEqual([{ type: "text", text: "run the tests" }]);
  });

  test("a thought tally keeps its token count", () => {
    const { wire, chat } = setup();

    wire.update({
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "" },
      _meta: { acpAdapter: { thinkingTokens: 12 } },
    });

    expect(chat.state.entries[0]).toMatchObject({ kind: "thought", thinkingTokens: 12 });
  });

  test("a permission request is titled by its tool call", async () => {
    const { wire, chat } = setup();

    void wire.client?.requestPermission({
      sessionId: "s1",
      toolCall: { toolCallId: "c1", title: "`rm -rf dist`", rawInput: { command: "rm -rf dist" } },
      options: [{ optionId: "y", name: "Allow", kind: "allow_once" }],
    });

    expect(chat.state.entries.at(-1)).toMatchObject({
      kind: "ask",
      ask: { type: "permission", request: { title: "`rm -rf dist`" } },
    });
    expect(chat.state.entries[0]).toMatchObject({
      kind: "tool",
      rawInput: { command: "rm -rf dist" },
    });
  });

  test("a permission request the agent withdraws closes in the Chat", async () => {
    const { wire, chat } = setup();
    const withdraw = new AbortController();
    const answered = wire.client?.requestPermission(
      {
        sessionId: "s1",
        toolCall: { toolCallId: "c1", title: "Run" },
        options: [{ optionId: "y", name: "Allow", kind: "allow_once" }],
      },
      withdraw.signal,
    );

    withdraw.abort();

    expect(await answered).toEqual({ outcome: { outcome: "cancelled" } });
    expect(chat.state.entries.at(-1)).toMatchObject({ kind: "ask", answer: { type: "withdrawn" } });
  });

  test("a form the agent withdraws closes in the Chat", async () => {
    const { wire, chat } = setup();
    const withdraw = new AbortController();
    const answered = wire.client?.createElicitation(
      { sessionId: "s1", mode: "form", message: "Which?", requestedSchema: {} } as never,
      withdraw.signal,
    );

    withdraw.abort();

    expect(await answered).toEqual({ action: "cancel" });
    expect(chat.state.entries.at(-1)).toMatchObject({ kind: "ask", answer: { type: "withdrawn" } });
  });
});

describe("prompts during a turn, with acp-adapter's queue", () => {
  test("are sent at once with their key, and wait until the turn ends", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();

    chat.send("second");
    await settle();

    expect(wire.sent).toHaveLength(2);
    expect(wire.sent[1]?.meta).toMatchObject({ idempotencyKey: expect.any(String) });
    expect(chat.state.pending.map((p) => textOf(p.prompt))).toEqual(["second"]);

    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.activity).toBe("running");
    expect(chat.state.entries.filter((e) => e.kind === "turn")).toHaveLength(2);
  });

  test("go to be taken into the turn at its next step, as acp-adapter's delivery says", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();

    chat.send("then this");
    await settle();

    expect(wire.sent[1]?.meta).toMatchObject({ acpAdapter: { delivery: "next" } });
    expect(chat.abilities).toEqual({ withdraw: true, delivery: CLAUDE });
  });

  test("an agent side that does not say how it delivers is offered no change of delivery", () => {
    const { chat } = setup(true, null);

    expect(chat.abilities).toEqual({ withdraw: true });
  });

  test("each read as the delivery the queue lists it with", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();

    wire.listed(["q1", "second", "later"]);

    expect(chat.state.pending[0]?.delivery).toBe("later");
  });

  test("a queued prompt's delivery is changed by its id", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    await chat.deliver(chat.state.pending[0]?.id ?? "", "now");

    expect(wire.delivered).toEqual([["q1", "now"]]);
    expect(chat.state.pending[0]?.delivery).toBe("now");
  });

  test("one sent next that leaves the queue during the turn was taken into it, and shows there", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    wire.listed();
    await settle();
    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    wire.sent[1]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.activity).toBe("idle");
    expect(chat.state.entries.filter((e) => e.kind === "turn")).toHaveLength(1);
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users.map((u) => u.kind === "user" && textOf(u.content))).toEqual(["first", "second"]);
  });

  test("one sent now that leaves the queue runs as its own turn once the turn in flight ends", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();
    chat.send("second");
    chat.send("third");
    await settle();
    wire.listed(["q1", "second", "next"], ["q2", "third", "now"]);

    wire.listed(["q1", "second", "next"]);
    await settle();
    expect(chat.state.pending.map((p) => textOf(p.prompt))).toEqual(["second", "third"]);
    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(chat.state.entries.filter((e) => e.kind === "turn")).toHaveLength(2);
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users.map((u) => u.kind === "user" && textOf(u.content))).toEqual(["first", "third"]);
  });

  test("those dropped as the turn is cancelled are not taken for taken in", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    chat.cancel();
    await settle();
    wire.listed();
    wire.sent[0]?.resolve({ stopReason: "cancelled" });
    wire.sent[1]?.resolve({ stopReason: "cancelled" });
    await settle();

    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users).toHaveLength(1);
  });

  test("a withdrawn prompt is removed from the agent's queue by its id", async () => {
    const { wire, chat } = setup(true);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();
    wire.sent[1]?.resolve({ stopReason: "cancelled" });
    await settle();

    expect(wire.removed).toEqual(["q1"]);
    expect(chat.state.pending).toEqual([]);
  });

  test("a withdrawal refused after the prompt left the queue mid-turn leaves it taken into that turn", async () => {
    const { wire, chat } = setup(true);
    let refuse: (removed: boolean) => void = () => {};
    wire.removal = new Promise((resolve) => {
      refuse = resolve;
    });
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    const withdrawn = chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();
    wire.listed();
    refuse(false);
    await withdrawn;
    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    wire.sent[1]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.filter((e) => e.kind === "turn")).toHaveLength(1);
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users.map((u) => u.kind === "user" && textOf(u.content))).toEqual(["first", "second"]);
    expect(wire.sent).toHaveLength(2);
  });

  test("a withdrawn prompt whose cancelled answer comes before the removal's is not taken for taken in", async () => {
    const { wire, chat } = setup(true);
    let remove: (removed: boolean) => void = () => {};
    wire.removal = new Promise((resolve) => {
      remove = resolve;
    });
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    const withdrawn = chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();
    wire.listed();
    wire.sent[1]?.resolve({ stopReason: "cancelled" });
    await settle();
    remove(true);
    await withdrawn;
    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(chat.state.pending).toEqual([]);
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users.map((u) => u.kind === "user" && textOf(u.content))).toEqual(["first"]);
  });

  test("a withdrawal refused only after the turn ended still leaves the prompt taken into that turn", async () => {
    const { wire, chat } = setup(true);
    let refuse: (removed: boolean) => void = () => {};
    wire.removal = new Promise((resolve) => {
      refuse = resolve;
    });
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    const withdrawn = chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();
    wire.listed();
    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    wire.sent[1]?.resolve({ stopReason: "end_turn" });
    await settle();
    refuse(false);
    await withdrawn;
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.filter((e) => e.kind === "turn")).toHaveLength(1);
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users.map((u) => u.kind === "user" && textOf(u.content))).toEqual(["first", "second"]);
    expect(chat.state.activity).toBe("idle");
  });

  test("a withdrawal refused while the prompt is still listed leaves it queued", async () => {
    const { wire, chat } = setup(true);
    wire.removal = Promise.resolve(false);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    wire.listed(["q1", "second", "next"]);

    await chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();

    expect(chat.state.pending.map((p) => textOf(p.prompt))).toEqual(["second"]);
    expect(chat.state.pending[0]?.asking).toBe(false);
  });
});

describe("prompts during a turn, with a plain v1 agent", () => {
  test("are held here and sent when the turn ends", async () => {
    const { wire, chat } = setup(false);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();

    expect(wire.sent).toHaveLength(1);
    expect(chat.state.pending.map((p) => p.sending)).toEqual([false]);

    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(wire.sent).toHaveLength(2);
    expect(chat.state.pending).toEqual([]);
  });

  test("a held prompt is withdrawn here", async () => {
    const { wire, chat } = setup(false);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();

    chat.withdraw(chat.state.pending[0]?.id ?? "");
    await settle();
    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(wire.sent).toHaveLength(1);
    expect(chat.state.pending).toEqual([]);
  });
});

describe("v1 sign-in", () => {
  test("a session that needs sign-in, and the way to sign in, pass through", async () => {
    const wire = new V1Wire(true);
    const signedIn: string[] = [];
    const connection = fromV1(
      Object.assign(wire, {
        signInRequired: true,
        auth: {
          methods: [{ id: "agent", name: "Sign in" }],
          authenticate: async (id: string) => {
            signedIn.push(id);
          },
        },
      }),
    );
    const chat = new ChatController(connection);
    expect(chat.state.signIn?.reason).toBe("not_signed_in");
    await chat.signIn("agent");
    expect(signedIn).toEqual(["agent"]);
  });

  test("the agent's sign-in status reaches the Chat", () => {
    const { wire, chat } = setup();
    wire.client?.authStatus?.({ state: "unauthenticated" });
    expect(chat.state.account).toEqual({ signedIn: false, label: null });
  });

  test("the connection closing reaches the Chat, which ends the work running", () => {
    const { wire, chat } = setup();
    wire.client?.sessionUpdate({
      sessionId: "s1",
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hi" } },
    } as V1.SessionNotification);
    chat.send("go");
    wire.client?.closed?.("exited");
    expect(chat.state.activity).toBe("idle");
  });

  test("once the connection closes, no prompt starts: what was held, and what comes after, fail", async () => {
    const { wire, chat } = setup(false);
    chat.send("A");
    await settle();
    chat.send("B");
    await settle();
    expect(wire.sent).toHaveLength(1);

    wire.client?.closed?.("exited");
    wire.sent[0]?.resolve({ stopReason: "cancelled" });
    await settle();
    chat.send("C");
    await settle();

    expect(wire.sent).toHaveLength(1);
    expect(chat.state.activity).toBe("idle");
    expect(chat.state.pending.map((p) => p.error !== null)).toEqual([true, true]);
  });
});

describe("v1 thought tallies", () => {
  test("the count a prompt's response carries is its turn's", async () => {
    const { wire, chat } = setup();
    chat.send("go");
    await settle();
    wire.sent[0]?.resolve({
      stopReason: "end_turn",
      _meta: { acpAdapter: { thinkingTokens: 33 } },
    } as V1.PromptResponse);
    await settle();
    expect(lastTurn(chat.state)?.thinkingTokens).toBe(33);
  });

  test("the count the response's usage carries is the turn's too", async () => {
    const { wire, chat } = setup();
    chat.send("go");
    await settle();
    wire.sent[0]?.resolve({
      stopReason: "end_turn",
      usage: {
        inputTokens: 1,
        outputTokens: 2,
        totalTokens: 3,
        _meta: { acpAdapter: { thinkingTokens: 7 } },
      },
    } as V1.PromptResponse);
    await settle();
    expect(lastTurn(chat.state)?.thinkingTokens).toBe(7);
  });
});

describe("a v1 session's settings", () => {
  const modes: V1.SessionModeState = {
    currentModeId: "ask",
    availableModes: [
      { id: "ask", name: "Ask before edits" },
      { id: "code", name: "Edit freely" },
    ],
  };

  test("its modes are its mode setting, kept current as the agent switches", () => {
    const wire = Object.assign(new V1Wire(false), { modes });
    const chat = new ChatController(fromV1(wire));
    expect(sessionSettings(chat.state.configOptions)).toMatchObject([
      { category: "mode", label: "Mode", value: "Ask before edits" },
    ]);

    wire.update({ sessionUpdate: "current_mode_update", currentModeId: "code" });

    expect(sessionSettings(chat.state.configOptions)).toMatchObject([
      { category: "mode", label: "Mode", value: "Edit freely" },
    ]);
  });

  test("its config options, when it sends them, stand in place of its modes", () => {
    const configOptions: V1.SessionConfigOption[] = [
      {
        type: "select",
        id: "model",
        name: "Model",
        category: "model",
        currentValue: "m1",
        options: [
          { value: "m1", name: "Model One" },
          { value: "m2", name: "Model Two" },
        ],
      },
    ];
    const wire = Object.assign(new V1Wire(false), { modes, configOptions });
    const chat = new ChatController(fromV1(wire));
    expect(sessionSettings(chat.state.configOptions).map((s) => s.value)).toEqual(["Model One"]);

    wire.update({
      sessionUpdate: "config_option_update",
      configOptions: [{ ...configOptions[0], currentValue: "m2" } as V1.SessionConfigOption],
    });

    expect(sessionSettings(chat.state.configOptions).map((s) => s.value)).toEqual(["Model Two"]);
  });

  test("a change goes to the agent by its v1 id, and its answer comes back named as v2 names it", async () => {
    const configOptions: V1.SessionConfigOption[] = [
      {
        type: "select",
        id: "model",
        name: "Model",
        currentValue: "m1",
        options: [
          { value: "m1", name: "Model One" },
          { value: "m2", name: "Model Two" },
        ],
      },
    ];
    const asked: Array<[string, string | boolean]> = [];
    const wire = Object.assign(new V1Wire(false), {
      configOptions,
      setConfigOption: async (configId: string, value: string | boolean) => {
        asked.push([configId, value]);
        return [{ ...configOptions[0], currentValue: value } as V1.SessionConfigOption];
      },
    });
    const connection = fromV1(wire);

    const answered = await connection.setConfigOption?.("model", "m2");

    expect(asked).toEqual([["model", "m2"]]);
    expect(answered).toMatchObject([{ configId: "model", currentValue: "m2" }]);
    expect(answered?.[0]).not.toHaveProperty("id");
  });

  test("one that has only modes, or cannot change its options, offers no change", () => {
    const setConfigOption = async () => [];
    expect(
      fromV1(Object.assign(new V1Wire(false), { modes, setConfigOption })).setConfigOption,
    ).toBeUndefined();
    expect(fromV1(new V1Wire(false)).setConfigOption).toBeUndefined();
  });
});

describe("a prompt's context over v1", () => {
  function given(context: boolean, withQueue = true) {
    const wire = new V1Wire(withQueue, CLAUDE);
    Object.assign(wire, { context });
    const chat = new ChatController(fromV1(wire));
    chat.promptContext = () => ["The timeline is empty."];
    return { wire, chat };
  }

  test("an agent side that is given context says so", () => {
    expect(fromV1(Object.assign(new V1Wire(true), { context: true })).abilities?.context).toBe(
      true,
    );
    expect(fromV1(new V1Wire(true)).abilities?.context).toBeUndefined();
  });

  test("goes with the prompt in acp-adapter's _meta, beside its delivery", async () => {
    const { wire, chat } = given(true);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();

    expect(wire.sent[0]?.meta).toMatchObject({
      acpAdapter: { context: ["The timeline is empty."] },
    });
    expect(wire.sent[1]?.meta).toMatchObject({
      acpAdapter: { delivery: "next", context: ["The timeline is empty."] },
    });
  });

  test("a prompt held here until the turn ends is sent with its context", async () => {
    const { wire, chat } = given(true, false);
    chat.send("first");
    await settle();
    chat.send("second");
    await settle();
    chat.promptContext = () => ["Something else."];

    wire.sent[0]?.resolve({ stopReason: "end_turn" });
    await settle();

    expect(wire.sent[1]?.meta).toMatchObject({
      acpAdapter: { context: ["The timeline is empty."] },
    });
  });

  test("none goes to an agent side that is not given context", async () => {
    const { wire, chat } = given(false);
    chat.send("first");
    await settle();

    expect(wire.sent[0]?.meta?.acpAdapter).not.toHaveProperty("context");
  });
});

test("what a v1 agent is doing, told by acp-adapter, reaches the Chat", () => {
  const wire = new V1Wire(true);
  const chat = new ChatController(fromV1(wire));
  chat.send("go");
  const activity = { type: "thinking", startedAt: 1, tokens: 350 } as const;

  wire.client?.activityChanged?.(activity);

  expect(chat.state.doing).toEqual(activity);
});
