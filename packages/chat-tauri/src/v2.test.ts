import { type ChatClient, type ChatConnection, ChatController } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import type { SessionInfo, ToUi, Transport } from "./connection.ts";
import { tauriChat } from "./v2.ts";

const INFO: SessionInfo = {
  sessionId: "s1",
  cwd: "/work/app",
  agent: { name: "acp-adapter" },
  extensions: true,
  protocol: 2,
  delivery: { now: "now", next: "next", recall: true },
};

class Host implements Transport {
  calls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
  replies = new Map<string, unknown>([["session", INFO]]);
  #listener: ((message: ToUi) => void) | null = null;
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    this.calls.push({ command, args });
    const reply = this.replies.get(command);
    return Promise.resolve((typeof reply === "function" ? reply(args) : reply) as T);
  }
  listen(onMessage: (message: ToUi) => void): Promise<void> {
    this.#listener = onMessage;
    return Promise.resolve();
  }
  send(message: ToUi): void {
    this.#listener?.(message);
  }
}

const client = (seen: unknown[]): ChatClient => ({
  sessionUpdate: (n) => seen.push(n),
  requestPermission: () =>
    Promise.resolve({ outcome: { outcome: "selected", optionId: "allow" } } as never),
  createElicitation: () => Promise.resolve({ action: "decline" } as never),
});

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("tauriChat over ACP v2", () => {
  test("is the session as a ChatConnection, its updates passed on as they came", async () => {
    const host = new Host();
    const { connection } = await tauriChat(host);
    const seen: unknown[] = [];
    connection.connect(client(seen));
    await tick();
    const update = { sessionId: "s1", update: { sessionUpdate: "state_update", state: "idle" } };
    host.send({ type: "sessionUpdate", notification: update as never });
    expect(seen).toEqual([update]);
    expect(connection.abilities).toEqual({
      withdraw: true,
      delivery: { now: "now", next: "next", recall: true },
    });
  });

  test("an agent acp-adapter only passes through is not offered a change of delivery or withdrawing", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, extensions: false });
    const { connection } = await tauriChat(host);
    expect(connection.abilities).toEqual({});
    expect(connection.withdraw).toBeUndefined();
    expect(connection.deliver).toBeUndefined();
  });

  test("a prompt goes with its key, its delivery in acp-adapter's _meta", async () => {
    const host = new Host();
    host.replies.set("prompt", { messageId: "m1" });
    const { connection } = await tauriChat(host);
    const prompt = [{ type: "text" as const, text: "hi" }];
    expect(await connection.prompt({ prompt, idempotencyKey: "k1", delivery: "next" })).toEqual({
      messageId: "m1",
    });
    expect(host.calls).toContainEqual({
      command: "prompt",
      args: { prompt, idempotencyKey: "k1", meta: { acpAdapter: { delivery: "next" } } },
    });
  });

  test("an agent that is given context says so, and a prompt's goes in acp-adapter's _meta", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, context: true });
    host.replies.set("prompt", { messageId: "m1" });
    const { connection } = await tauriChat(host);
    const prompt = [{ type: "text" as const, text: "hi" }];

    expect(connection.abilities?.context).toBe(true);
    await connection.prompt({ prompt, idempotencyKey: "k1", context: ["The timeline is empty."] });

    expect(host.calls).toContainEqual({
      command: "prompt",
      args: {
        prompt,
        idempotencyKey: "k1",
        meta: { acpAdapter: { context: ["The timeline is empty."] } },
      },
    });
  });

  test("no context goes to an agent that is not given it", async () => {
    const host = new Host();
    host.replies.set("prompt", { messageId: "m1" });
    const { connection } = await tauriChat(host);
    const prompt = [{ type: "text" as const, text: "hi" }];

    expect(connection.abilities?.context).toBeUndefined();
    await connection.prompt({ prompt, idempotencyKey: "k1", context: ["The timeline is empty."] });

    expect(host.calls).toContainEqual({
      command: "prompt",
      args: { prompt, idempotencyKey: "k1", meta: null },
    });
  });

  test("a prompt the Rust side refuses keeps the whole error, its data and all", async () => {
    const host = new Host();
    const refused = { code: -32603, message: "Internal error", data: { method: "session/prompt" } };
    host.replies.set("prompt", () => Promise.reject(refused));
    const { connection } = await tauriChat(host);
    const chat = new ChatController(connection);

    chat.send("hi");
    await tick();

    expect(chat.state.pending[0]?.error).toEqual({ summary: "Internal error", ...refused });
  });

  test("a held prompt is withdrawn by the id acp-adapter holds it under", async () => {
    const host = new Host();
    let resolve: (r: unknown) => void = () => {};
    host.replies.set("prompt", () => new Promise((r) => (resolve = r)));
    host.replies.set("queue_remove", true);
    const { connection } = await tauriChat(host);
    connection.connect(client([]));
    await tick();
    void connection.prompt({ prompt: [], idempotencyKey: "k1" });
    host.send({ type: "queueChanged", sessionId: "s1", prompts: [{ promptId: "p1", prompt: [] }] });
    expect(await connection.withdraw?.("k1")).toBe(true);
    expect(host.calls).toContainEqual({ command: "queue_remove", args: { promptId: "p1" } });
    resolve({ messageId: "m" });
  });

  test("a prompt listed ahead of others is withdrawn by its own id, not by its place", async () => {
    const host = new Host();
    host.replies.set("prompt", () => new Promise(() => {}));
    host.replies.set("queue_remove", true);
    const { connection } = await tauriChat(host);
    connection.connect(client([]));
    await tick();
    const text = (t: string) => [{ type: "text" as const, text: t }];
    void connection.prompt({ prompt: text("B"), idempotencyKey: "kB" });
    void connection.prompt({ prompt: text("C"), idempotencyKey: "kC" });
    host.send({
      type: "queueChanged",
      sessionId: "s1",
      prompts: [
        { promptId: "pB", prompt: text("B") },
        { promptId: "pC", prompt: text("C") },
      ],
    });
    void connection.prompt({ prompt: text("D"), idempotencyKey: "kD" });
    host.send({
      type: "queueChanged",
      sessionId: "s1",
      prompts: [
        { promptId: "pD", prompt: text("D") },
        { promptId: "pB", prompt: text("B") },
        { promptId: "pC", prompt: text("C") },
      ],
    });
    await connection.withdraw?.("kB");
    await connection.withdraw?.("kD");
    const removed = host.calls.filter((c) => c.command === "queue_remove").map((c) => c.args);
    expect(removed).toEqual([{ promptId: "pB" }, { promptId: "pD" }]);
  });

  test("a held prompt is known by what it says, its keys in any order, and never by its place", async () => {
    const host = new Host();
    host.replies.set("prompt", () => new Promise(() => {}));
    host.replies.set("queue_remove", true);
    const { connection } = await tauriChat(host);
    connection.connect(client([]));
    await tick();
    void connection.prompt({ prompt: [{ type: "text", text: "A" }], idempotencyKey: "kA" });
    void connection.prompt({ prompt: [{ type: "text", text: "B" }], idempotencyKey: "kB" });
    host.send({
      type: "queueChanged",
      sessionId: "s1",
      prompts: [
        { promptId: "pB", prompt: [{ text: "B", type: "text" }] },
        { promptId: "pX", prompt: [{ type: "text", text: "unknown" }] },
      ] as never,
    });
    expect(await connection.withdraw?.("kA")).toBe(false);
    await connection.withdraw?.("kB");
    const removed = host.calls.filter((c) => c.command === "queue_remove").map((c) => c.args);
    expect(removed).toEqual([{ promptId: "pB" }]);
  });

  test("a queued prompt's delivery is changed by the id acp-adapter queues it under", async () => {
    const host = new Host();
    host.replies.set("prompt", () => new Promise(() => {}));
    host.replies.set("queue_deliver", "changed");
    const { connection } = await tauriChat(host);
    connection.connect(client([]));
    await tick();
    void connection.prompt({ prompt: [], idempotencyKey: "k1" });
    host.send({ type: "queueChanged", sessionId: "s1", prompts: [{ promptId: "p1", prompt: [] }] });

    expect(await connection.deliver?.("k1", "later")).toBe("changed");
    expect(await connection.deliver?.("unknown", "later")).toBe("absent");
    expect(host.calls).toContainEqual({
      command: "queue_deliver",
      args: { promptId: "p1", delivery: "later" },
    });
  });

  test("what the agent is doing reaches the Chat, another session's does not", async () => {
    const host = new Host();
    const { connection } = await tauriChat(host);
    const told: unknown[] = [];
    connection.connect({ ...client([]), activityChanged: (activity) => told.push(activity) });
    await tick();
    const activity = { type: "thinking", startedAt: 1, tokens: 350 } as const;
    host.send({ type: "activityChanged", sessionId: "s1", activity });
    host.send({ type: "activityChanged", sessionId: "child", activity });
    host.send({ type: "activityChanged", sessionId: "s1", activity: null });
    expect(told).toEqual([activity, null]);
  });

  test("the queue reaches the Chat by each prompt's key, with the delivery acp-adapter lists", async () => {
    const host = new Host();
    host.replies.set("prompt", () => new Promise(() => {}));
    const { connection } = await tauriChat(host);
    const listed: unknown[] = [];
    connection.connect({ ...client([]), queueChanged: (queue) => listed.push(queue) });
    await tick();
    const text = (t: string) => [{ type: "text" as const, text: t }];
    void connection.prompt({ prompt: text("A"), idempotencyKey: "kA" });

    host.send({
      type: "queueChanged",
      sessionId: "s1",
      prompts: [
        { promptId: "pA", prompt: text("A"), delivery: "next" },
        { promptId: "pX", prompt: text("unknown"), delivery: "later" },
      ],
    });

    expect(listed).toEqual([[{ idempotencyKey: "kA", delivery: "next" }]]);
  });

  test("a sign-in's _meta goes to the host with the method", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    host.replies.set("authenticate", { ...INFO, sessionId: "s2", signInRequired: false });
    const { connection } = await tauriChat(host);
    await connection.auth?.authenticate("gemini-api-key", { "api-key": "AIza-secret" });
    expect(host.calls).toContainEqual({
      command: "authenticate",
      args: { methodId: "gemini-api-key", meta: { "api-key": "AIza-secret" } },
    });
  });

  test("what the session signing in opens says before signing in ends reaches its own Chat", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    let opened: (info: SessionInfo) => void = () => {};
    host.replies.set("authenticate", () => new Promise((r) => (opened = r)));
    let reopened: ChatConnection | null = null;
    const { connection } = await tauriChat(host, { onReopen: (next) => (reopened = next) });
    const before: unknown[] = [];
    connection.connect(client(before));
    await tick();
    const signingIn = connection.auth?.authenticate("claude-login");
    await tick();
    const commands = {
      sessionId: "s2",
      update: { sessionUpdate: "available_commands_update", availableCommands: [] },
    };
    host.send({ type: "sessionUpdate", notification: commands as never });
    opened({ ...INFO, sessionId: "s2" });
    await signingIn;
    const after: unknown[] = [];
    (reopened as ChatConnection | null)?.connect(client(after));
    expect(before).toEqual([]);
    expect(after).toEqual([commands]);
  });

  test("what the connection says while signing in reaches both Chats, in order with the rest", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    let opened: (info: SessionInfo) => void = () => {};
    host.replies.set("authenticate", () => new Promise((r) => (opened = r)));
    let reopened: ChatConnection | null = null;
    const { connection } = await tauriChat(host, { onReopen: (next) => (reopened = next) });
    const said = (to: string[]): ChatClient => ({
      ...client([]),
      sessionUpdate: () => to.push("update"),
      authStatus: () => to.push("status"),
      closed: () => to.push("closed"),
    });
    const before: string[] = [];
    connection.connect(said(before));
    await tick();
    const signingIn = connection.auth?.authenticate("claude-login");
    await tick();
    const running = {
      sessionId: "s2",
      update: { sessionUpdate: "state_update", state: "running" },
    };
    host.send({ type: "sessionUpdate", notification: running as never });
    host.send({ type: "authStatus", status: { state: "authenticated" } });
    host.send({ type: "closed", error: "exited" });
    opened({ ...INFO, sessionId: "s2" });
    await signingIn;
    const after: string[] = [];
    (reopened as ChatConnection | null)?.connect(said(after));
    expect(after).toEqual(["update", "status", "update", "closed"]);
    expect(before).toEqual(["status", "update", "closed"]);
  });

  test("a sign-in that fails after the connection closed still leaves the Chat closed", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    let failed: (error: Error) => void = () => {};
    host.replies.set("authenticate", () => new Promise((_, reject) => (failed = reject)));
    const { connection } = await tauriChat(host);
    const said: string[] = [];
    connection.connect({
      ...client([]),
      sessionUpdate: (n) =>
        said.push((n as { update: { sessionUpdate: string } }).update.sessionUpdate),
      closed: () => said.push("closed"),
    });
    await tick();
    const signingIn = connection.auth?.authenticate("claude-login");
    await tick();
    const running = {
      sessionId: "s2",
      update: { sessionUpdate: "state_update", state: "running" },
    };
    host.send({ type: "sessionUpdate", notification: running as never });
    host.send({ type: "closed", error: "exited" });
    failed(new Error("sign-in failed"));
    await expect(signingIn).rejects.toThrow("sign-in failed");
    expect(said).toEqual(["notice", "closed", "state_update", "closed"]);
  });

  test("the agent's sign-in status reaches the Chat", async () => {
    const host = new Host();
    const { connection } = await tauriChat(host);
    const statuses: unknown[] = [];
    connection.connect({ ...client([]), authStatus: (status) => statuses.push(status) });
    await tick();
    host.send({ type: "authStatus", status: { state: "unauthenticated" } });
    expect(statuses).toEqual([{ state: "unauthenticated" }]);
  });

  test("the agent's end is told to the Chat", async () => {
    const host = new Host();
    const { connection } = await tauriChat(host);
    const ended: Array<string | null> = [];
    connection.connect({ ...client([]), closed: (error) => ended.push(error) });
    await tick();
    host.send({ type: "closed", error: "claude exited" });
    expect(ended).toEqual(["claude exited"]);
  });

  test("a permission is answered under its id", async () => {
    const host = new Host();
    const { connection } = await tauriChat(host);
    connection.connect(client([]));
    await tick();
    host.send({ type: "requestPermission", id: 4, request: {} as never });
    await tick();
    expect(host.calls).toContainEqual({
      command: "answer",
      args: { id: 4, response: { outcome: { outcome: "selected", optionId: "allow" } } },
    });
  });

  test("an ask the agent withdraws has its signal aborted, and only that ask", async () => {
    const host = new Host();
    const { connection } = await tauriChat(host);
    const signals = new Map<string, AbortSignal | undefined>();
    connection.connect({
      ...client([]),
      requestPermission: (_, signal) => {
        signals.set("permission", signal);
        return new Promise(() => {});
      },
      createElicitation: (_, signal) => {
        signals.set("elicitation", signal);
        return new Promise(() => {});
      },
    });
    await tick();
    host.send({ type: "requestPermission", id: 4, request: {} as never });
    host.send({ type: "createElicitation", id: 5, request: {} as never });

    host.send({ type: "withdrawn", id: 4 });

    expect(signals.get("permission")?.aborted).toBe(true);
    expect(signals.get("elicitation")?.aborted).toBe(false);
  });

  test("an agent that speaks only v1 is reached through fromV1", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, protocol: 1, extensions: false, delivery: null });
    const { connection } = await tauriChat(host);
    expect(connection.abilities).toEqual({ withdraw: true });
    host.replies.set("prompt", { stopReason: "end_turn" });
    const seen: unknown[] = [];
    connection.connect(client(seen));
    await connection.prompt({ prompt: [], idempotencyKey: "k" });
    expect(host.calls.find((c) => c.command === "prompt")?.args).toMatchObject({
      meta: { idempotencyKey: "k" },
    });
  });
});

describe("what a prompt may carry", () => {
  test("images only when the agent said it takes them", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, images: true });
    const { connection } = await tauriChat(host);
    expect(connection.promptCapabilities).toEqual({ image: true });
    const plain = await tauriChat(new Host());
    expect(plain.connection.promptCapabilities).toEqual({ image: false });
  });
});

describe("renaming the session", () => {
  test("goes to the agent when it said it can", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, canSetTitle: true });
    const { connection } = await tauriChat(host);
    await connection.setTitle?.("Login loop");
    expect(host.calls).toContainEqual({ command: "set_title", args: { title: "Login loop" } });
  });

  test("is not offered when it did not", async () => {
    const { connection } = await tauriChat(new Host());
    expect(connection.setTitle).toBeUndefined();
  });
});

describe("reading what fills the context window", () => {
  test("asks the agent when it said it tells", async () => {
    const host = new Host();
    const told = { used: 30, size: 100, parts: [{ name: "Tools", tokens: 30, kind: "used" }] };
    host.replies.set("session", { ...INFO, contextBreakdown: true });
    host.replies.set("read_context", told);
    const { connection } = await tauriChat(host);
    expect(await connection.readContext?.()).toEqual(told);
  });

  test("is not offered when it did not", async () => {
    const { connection } = await tauriChat(new Host());
    expect(connection.readContext).toBeUndefined();
  });
});

describe("the agent's MCP servers", () => {
  test("are read and changed through the agent when it said it does", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, mcp: true });
    host.replies.set("mcp_servers", { servers: [{ name: "docs", status: "connected" }] });
    host.replies.set("change_mcp_server", { signInUrl: "https://example.com" });
    const { connection } = await tauriChat(host);
    expect(await connection.mcp?.list()).toEqual([{ name: "docs", status: "connected" }]);
    expect(await connection.mcp?.change("docs", { action: "sign_in" })).toEqual({
      signInUrl: "https://example.com",
    });
    expect(host.calls).toContainEqual({
      command: "change_mcp_server",
      args: { server: "docs", change: { action: "sign_in" } },
    });
  });

  test("are not offered when it did not", async () => {
    const { connection } = await tauriChat(new Host());
    expect(connection.mcp).toBeUndefined();
  });
});

describe("changing a setting", () => {
  test("goes to the agent, and resolves with every option as the agent answered", async () => {
    const host = new Host();
    const options = [{ type: "select", configId: "model", currentValue: "large" }];
    host.replies.set("set_config_option", { configOptions: options });
    const { connection } = await tauriChat(host);
    expect(await connection.setConfigOption?.("model", "large")).toEqual(options);
    expect(host.calls).toContainEqual({
      command: "set_config_option",
      args: { configId: "model", value: "large" },
    });
  });
});
