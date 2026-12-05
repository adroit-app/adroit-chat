import type { ChatClient } from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import type { SessionInfo, ToUi, Transport } from "./connection.ts";
import { tauriChat } from "./v2.ts";

const INFO: SessionInfo = {
  sessionId: "s1",
  cwd: "/work/app",
  agent: { name: "acp-adapter" },
  extensions: true,
  protocol: 2,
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
    expect(connection.abilities).toEqual({ steer: true, withdraw: true });
  });

  test("a prompt goes with its key, steering in acp-adapter's _meta", async () => {
    const host = new Host();
    host.replies.set("prompt", { messageId: "m1" });
    const { connection } = await tauriChat(host);
    const prompt = [{ type: "text" as const, text: "hi" }];
    expect(await connection.prompt({ prompt, idempotencyKey: "k1", steer: true })).toEqual({
      messageId: "m1",
    });
    expect(host.calls).toContainEqual({
      command: "prompt",
      args: { prompt, idempotencyKey: "k1", meta: { acpAdapter: { steer: true } } },
    });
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

  test("an agent that speaks only v1 is reached through fromV1", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, protocol: 1, extensions: false });
    const { connection } = await tauriChat(host);
    expect(connection.abilities).toEqual({ steer: true, withdraw: true });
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
