import {
  type BackgroundWork,
  ChatController,
  lastTurn,
  type SessionConfigOption,
  textOf,
} from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import { chunks, FakeAgent } from "./agent.ts";

function setup(options: ConstructorParameters<typeof FakeAgent>[0] = {}) {
  const agent = new FakeAgent({ pace: "instant", ...options });
  const chat = new ChatController(agent);
  agent.driver = { send: (text) => chat.send(text), scrollUp: () => {} };
  return { agent, chat };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** The kinds of update `agent` tells, in the order it tells them. */
function listen(agent: FakeAgent): string[] {
  const told: string[] = [];
  const unasked = () => Promise.reject(new Error("not asked in this test"));
  agent.connect({
    sessionUpdate: (n) => told.push(n.update.sessionUpdate),
    requestPermission: unasked,
    createElicitation: unasked,
  });
  return told;
}

const CLAUDE = { now: "now", next: "next", recall: true } as const;
const CODEX = { now: "next", next: "next", recall: false } as const;

describe("the fake agent", () => {
  test("streams a message a few words at a time under one id", async () => {
    const { agent, chat } = setup();

    await agent.play([{ type: "say", text: "one two three four five" }]);

    expect(chat.state.entries).toHaveLength(1);
    const entry = chat.state.entries[0];
    expect(entry?.kind === "agent" && entry.content.length).toBe(2);
    expect(entry?.kind === "agent" && textOf(entry.content)).toBe("one two three four five");
  });

  test("plays a tool call from pending to completed with its output", async () => {
    const { agent, chat } = setup();

    await agent.play([{ type: "tool", title: "Read a.ts", kind: "read", output: "body" }]);

    expect(chat.state.entries[0]).toMatchObject({
      kind: "tool",
      title: "Read a.ts",
      toolKind: "read",
      status: "completed",
    });
  });

  test("by default tells the prompt it took in before the turn it begins", async () => {
    const agent = new FakeAgent({ pace: "instant" });
    const told = listen(agent);

    await agent.prompt({ prompt: [{ type: "text", text: "hi" }], idempotencyKey: "k1" });
    await settle();

    expect(told.slice(0, 2)).toEqual(["user_message", "state_update"]);
  });

  test("turn first, begins the turn before it tells the prompt it took in, as acp-adapter does", async () => {
    const agent = new FakeAgent({ pace: "instant", turnFirst: true });
    const told = listen(agent);

    await agent.prompt({ prompt: [{ type: "text", text: "hi" }], idempotencyKey: "k1" });
    await settle();

    expect(told[0]).toBe("state_update");
    expect(told[1]).toBe("user_message");
    expect(told.filter((t) => t === "state_update")).toHaveLength(2);
  });

  test("holds a prompt sent while it works, and inserts it when the work ends", async () => {
    const { agent, chat } = setup();

    await agent.play([{ type: "start" }, { type: "send", text: "later" }]);
    expect(chat.state.pending).toHaveLength(1);

    await agent.play([{ type: "stop" }]);
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.some((e) => e.kind === "user")).toBe(true);
  });

  test("a slow agent takes a prompt sent while idle in only after a while", async () => {
    const { agent, chat } = setup({ pace: "live", takeIn: 20 });

    await agent.play([{ type: "send", text: "hello" }]);
    const before = chat.state.pending.map((p) => p.sending);
    await new Promise((r) => setTimeout(r, 40));

    expect(before).toEqual([true]);
    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.filter((e) => e.kind === "user")).toHaveLength(1);
  });

  test("played at once, a slow agent leaves the prompt not yet taken in", async () => {
    const { agent, chat } = setup({ takeIn: 20 });

    await agent.play([{ type: "send", text: "hello" }]);
    await new Promise((r) => setTimeout(r, 40));

    expect(chat.state.pending.map((p) => p.sending)).toEqual([true]);
    expect(chat.state.entries).toEqual([]);
  });

  test("inserts a prompt at once when it takes prompts in as they come", async () => {
    const { agent, chat } = setup({ whileWorking: "take-in" });

    await agent.play([{ type: "start" }, { type: "send", text: "also this" }]);
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.activity).toBe("running");
  });

  test("cancel stops the work and drops the prompts it held", async () => {
    const { agent, chat } = setup();

    await agent.play([{ type: "start" }, { type: "send", text: "held" }]);
    chat.cancel();
    await settle();

    expect(chat.state.activity).toBe("idle");
    expect(chat.state.pending[0]?.error).toMatchObject({
      summary: "Request cancelled",
      code: -32800,
    });
  });

  test("cancel between turns stops only the work it runs but cannot name", async () => {
    const { agent, chat } = setup();
    const shell = { type: "terminal", terminalId: "t1" } as const;
    const unnamed = (reason: string) =>
      ({ type: "_acp-adapter/unreported-work", reason }) as BackgroundWork;

    await agent.play([{ type: "start" }]);
    await agent.play([{ type: "stop", background: [shell, unnamed("native_running")] }]);
    chat.cancel();
    expect(chat.state.background).toEqual([shell]);

    await agent.play([{ type: "stop", background: [unnamed("coverage_lost")] }]);
    chat.cancel();
    expect(chat.state.background).toEqual([unnamed("coverage_lost")]);
  });

  test("gives back a prompt it holds, which then never runs", async () => {
    const { agent, chat } = setup();
    await agent.play([{ type: "start" }, { type: "send", text: "held" }]);

    const withdrawn = await chat.withdraw(chat.state.pending[0]?.id ?? "");
    await agent.play([{ type: "stop" }]);
    await settle();

    expect(agent.abilities.withdraw).toBe(true);
    expect(withdrawn).toBe(true);
    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.some((e) => e.kind === "user")).toBe(false);
  });

  test("delivers per prompt only when told how", () => {
    expect(setup().agent.abilities.delivery).toBeUndefined();
    expect(setup().agent.deliver).toBeUndefined();
    expect(setup({ delivery: CLAUDE }).agent.abilities.delivery).toEqual(CLAUDE);
  });

  test("lists a prompt it holds as it honours one sent next", async () => {
    const { agent, chat } = setup({ delivery: CODEX });

    await agent.play([{ type: "start" }, { type: "send", text: "then this" }]);

    expect(chat.state.pending[0]?.delivery).toBe("next");
  });

  test("takes the prompts it was given to go next into the turn at its next step", async () => {
    const { agent, chat } = setup({ delivery: CLAUDE });
    await agent.play([{ type: "start" }, { type: "send", text: "then this" }]);
    const queued = chat.state.pending.length;

    await agent.play([{ type: "next-step" }]);
    await settle();

    expect(queued).toBe(1);
    expect(chat.state.pending).toEqual([]);
    expect(chat.state.activity).toBe("running");
    const users = chat.state.entries.filter((e) => e.kind === "user");
    expect(users).toHaveLength(1);
  });

  test("holds a prompt held until the turn ends past its next step", async () => {
    const { agent, chat } = setup({ delivery: CLAUDE });
    await agent.play([{ type: "start" }, { type: "send", text: "then this" }]);
    await chat.deliver(chat.state.pending[0]?.id ?? "", "later");

    await agent.play([{ type: "next-step" }]);
    await settle();

    expect(chat.state.pending.map((p) => p.delivery)).toEqual(["later"]);
  });

  test("keeps a prompt it was given when it cannot give one back", async () => {
    const { agent, chat } = setup({ delivery: CODEX });
    await agent.play([{ type: "start" }, { type: "send", text: "then this" }]);
    const id = chat.state.pending[0]?.id ?? "";

    await chat.deliver(id, "later");
    const withdrawn = await chat.withdraw(id);

    expect(chat.state.pending[0]?.delivery).toBe("next");
    expect(withdrawn).toBe(false);
  });

  test("takes a prompt it holds in at once when asked to send it now", async () => {
    const { agent, chat } = setup({ delivery: CLAUDE });
    await agent.play([{ type: "start" }, { type: "send", text: "now, please" }]);

    await chat.deliver(chat.state.pending[0]?.id ?? "", "now");
    await settle();

    expect(chat.state.pending).toEqual([]);
    expect(chat.state.entries.some((e) => e.kind === "user")).toBe(true);
    expect(chat.state.activity).toBe("running");
  });

  test("holds a prompt until the turn ends when asked to", async () => {
    const { agent, chat } = setup({ delivery: CLAUDE });
    await agent.play([{ type: "start" }, { type: "send", text: "afterwards" }]);

    await chat.deliver(chat.state.pending[0]?.id ?? "", "later");

    expect(chat.state.pending[0]).toMatchObject({ delivery: "later", asking: false });
  });

  test("stops at an ask when it plays at once, leaving the ask open", async () => {
    const { agent, chat } = setup();

    await agent.play([
      {
        type: "permission",
        request: { title: "Run?", options: [{ optionId: "y", name: "Yes", kind: "allow_once" }] },
      },
      { type: "say", text: "never reached" },
    ]);

    expect(chat.state.entries.map((e) => e.kind)).toEqual(["ask"]);
  });

  test("withdraws an ask it stops waiting on, and goes on past it", async () => {
    const { agent, chat } = setup();

    await agent.play([
      {
        type: "permission",
        request: { title: "Run?", options: [{ optionId: "y", name: "Yes", kind: "allow_once" }] },
        withdrawAfter: 1000,
      },
      { type: "say", text: "went on" },
    ]);

    expect(chat.state.entries.map((e) => e.kind)).toEqual(["ask", "agent"]);
    expect(chat.state.entries[0]).toMatchObject({ answer: { type: "withdrawn" } });
  });

  test("answers a prompt the user sends while idle", async () => {
    const { chat } = setup();

    chat.send("hi");
    await settle();
    await settle();

    expect(chat.state.entries.map((e) => e.kind)).toEqual(["user", "turn", "agent"]);
  });

  test("ends a turn in the error it is told, its data and all", async () => {
    const { agent, chat } = setup();
    const error = { code: -32603, message: "Internal error", data: { reason: "overloaded" } };

    await agent.play([{ type: "start" }, { type: "stop", reason: "error", error }]);

    expect(lastTurn(chat.state)?.error).toEqual({ summary: "overloaded", ...error });
  });

  test("ends a turn in an error told only as text, as an internal error", async () => {
    const { agent, chat } = setup();

    await agent.play([{ type: "start" }, { type: "stop", reason: "error", error: "boom" }]);

    expect(lastTurn(chat.state)?.error).toMatchObject({ summary: "boom", code: -32603 });
  });
});

test("text is streamed in pieces that join back into it", () => {
  const text = "Hello there, this is  a test\nwith lines.";
  expect(chunks(text).join("")).toBe(text);
});

describe("the fake agent's sign-in", () => {
  const methods = [
    { id: "login", name: "Log in" },
    { id: "key", name: "API key", _meta: { "api-key": { provider: "google" } } },
  ];

  test("takes a method that asks for an API key with the key, and remembers what it was given", async () => {
    const { agent, chat } = setup({ signIn: { required: true, methods } });
    await chat.signIn("key", { apiKey: "AIza-fake" });
    expect(chat.state.signIn).toBeNull();
    expect(agent.signIns).toEqual([{ methodId: "key", meta: { "api-key": "AIza-fake" } }]);
  });

  test("refuses a method that asks for an API key without one", async () => {
    const { chat } = setup({ signIn: { required: true, methods } });
    await chat.signIn("key");
    expect(chat.state.signIn?.error?.summary).toBe("An API key is required");
  });

  test("takes a method that asks for nothing as it is", async () => {
    const { agent, chat } = setup({ signIn: { required: true, methods } });
    await chat.signIn("login");
    expect(chat.state.signIn).toBeNull();
    expect(agent.signIns).toEqual([{ methodId: "login" }]);
  });
});

describe("the fake agent's settings", () => {
  const model = (currentValue: string): SessionConfigOption => ({
    type: "select",
    configId: "model",
    name: "Model",
    category: "model",
    currentValue,
    options: [
      { value: "opus", name: "Opus" },
      { value: "sonnet", name: "Sonnet" },
      { value: "haiku", name: "Haiku" },
    ],
  });

  test("takes a change and answers with every option as it then stands", async () => {
    const agent = new FakeAgent({ pace: "instant", configOptions: [model("opus")] });
    expect(await agent.setConfigOption("model", "sonnet")).toEqual([model("sonnet")]);
    expect(await agent.setConfigOption("model", "opus")).toEqual([model("opus")]);
  });

  test("refuses what it is told to refuse, and what it does not offer, as ACP does", async () => {
    const agent = new FakeAgent({
      pace: "instant",
      configOptions: [model("opus")],
      configRefusals: [{ configId: "model", value: "haiku", reason: "Haiku is not on your plan" }],
    });
    await expect(agent.setConfigOption("model", "haiku")).rejects.toEqual({
      code: -32602,
      message: "Haiku is not on your plan",
    });
    await expect(agent.setConfigOption("model", "gpt")).rejects.toMatchObject({ code: -32602 });
    await expect(agent.setConfigOption("speed", "fast")).rejects.toMatchObject({ code: -32602 });
    expect(await agent.setConfigOption("model", "sonnet")).toEqual([model("sonnet")]);
  });
});

describe("what fills the context window", () => {
  test("is told by an agent given it, and asked of no other", async () => {
    const breakdown = { used: 30, size: 100, parts: [] };
    expect(await new FakeAgent({ pace: "instant", breakdown }).readContext?.()).toEqual(breakdown);
    expect(new FakeAgent().readContext).toBeUndefined();
  });

  test("is refused with why by an agent told to", async () => {
    const agent = new FakeAgent({ pace: "instant", breakdown: { refused: "too old" } });
    await expect(agent.readContext?.()).rejects.toEqual({ code: -32603, message: "too old" });
  });
});

describe("MCP servers", () => {
  test("stand as the changes asked of them leave them", async () => {
    const { mcp } = new FakeAgent({
      mcp: {
        servers: [
          { name: "docs", status: "connected" },
          { name: "broken", status: "failed" },
        ],
        refusals: { broken: "ENOENT" },
      },
    });
    await mcp?.change("docs", { action: "disable" });
    await expect(mcp?.change("broken", { action: "reconnect" })).rejects.toMatchObject({
      data: "ENOENT",
    });
    expect((await mcp?.list())?.map((s) => s.status)).toEqual(["disabled", "failed"]);
    expect(new FakeAgent().mcp).toBeUndefined();
  });
});

describe("a prompt's context", () => {
  test("an agent that is given context says so, and keeps each prompt's", () => {
    const { agent, chat } = setup({ context: true });
    chat.promptContext = () => ["The timeline is empty."];

    chat.send("hello");

    expect(agent.abilities.context).toBe(true);
    expect(agent.contexts).toEqual([["The timeline is empty."]]);
  });

  test("an agent that is not says nothing of it, and is given none", () => {
    const { agent, chat } = setup();
    chat.promptContext = () => ["The timeline is empty."];

    chat.send("hello");

    expect(agent.abilities.context).toBeUndefined();
    expect(agent.contexts).toEqual([]);
  });
});
