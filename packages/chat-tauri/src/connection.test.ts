import {
  ChatController,
  fromV1,
  type HeldPrompt,
  lastTurn,
  type V1,
  type V1Client,
  type V1Connection,
} from "@adroit-app/chat-core";
import { describe, expect, test } from "vitest";
import {
  type SessionInfo,
  type ToUi,
  type Transport,
  imagePicker,
  imageWindow,
  fileFinder,
  pathProvider,
  systemOpener,
  systemImageActions,
  tauriConnection,
  terminalSignIn,
} from "./connection.ts";

const INFO: SessionInfo = {
  sessionId: "s1",
  cwd: "/work/app",
  agent: { name: "acp-adapter", title: "Claude Code (acp-adapter)" },
  extensions: true,
};

/** The Rust side, played by hand: what the webview invoked, and a way to send it messages. */
class Host implements Transport {
  calls: Array<{ command: string; args: Record<string, unknown> | undefined }> = [];
  replies = new Map<string, unknown>([["session", INFO]]);
  #listener: ((message: ToUi) => void) | null = null;

  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    this.calls.push({ command, args });
    return Promise.resolve(this.replies.get(command) as T);
  }

  listen(onMessage: (message: ToUi) => void): Promise<void> {
    this.#listener = onMessage;
    return Promise.resolve();
  }

  send(message: ToUi): void {
    this.#listener?.(message);
  }
}

function client(over: Partial<V1Client> = {}): V1Client & { seen: unknown[] } {
  const seen: unknown[] = [];
  return {
    seen,
    sessionUpdate: (n) => seen.push(n),
    requestPermission: () =>
      Promise.resolve({ outcome: { outcome: "selected", optionId: "allow" } }),
    createElicitation: () => Promise.resolve({ action: "decline" } as V1.CreateElicitationResponse),
    queueChanged: (p: HeldPrompt[]) => seen.push(p),
    ...over,
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("tauriConnection", () => {
  test("is the session the Rust side opened", async () => {
    const { connection, info } = await tauriConnection(new Host());
    expect(connection.sessionId).toBe("s1");
    expect(info).toEqual(INFO);
  });

  test("offers acp-adapter's queue only when the agent side has its extensions", async () => {
    const plain = new Host();
    plain.replies.set("session", { ...INFO, extensions: false });
    expect((await tauriConnection(new Host())).connection.queue).toBeDefined();
    expect((await tauriConnection(plain)).connection.queue).toBeUndefined();
  });

  test("a prompt is invoked with its meta and resolves with the response", async () => {
    const host = new Host();
    host.replies.set("prompt", { stopReason: "end_turn" });
    const { connection } = await tauriConnection(host);
    const prompt = [{ type: "text" as const, text: "hi" }];
    const response = await connection.prompt({ prompt, _meta: { idempotencyKey: "k" } });
    expect(response).toEqual({ stopReason: "end_turn" });
    expect(host.calls).toContainEqual({
      command: "prompt",
      args: { prompt, meta: { idempotencyKey: "k" } },
    });
  });

  test("a prompt the Rust side refuses fails its turn with the whole error, its data and all", async () => {
    const host = new Host();
    const refused = { code: -32603, message: "Internal error", data: "the model is overloaded" };
    host.replies.set("prompt", Promise.reject(refused));
    const { connection } = await tauriConnection(host);
    const chat = new ChatController(fromV1(connection));

    chat.send("hi");
    await tick();
    await tick();

    expect(lastTurn(chat.state)?.error).toEqual({ summary: "the model is overloaded", ...refused });
  });

  test("a config change is invoked, and resolves with the options the agent answered with", async () => {
    const host = new Host();
    const options = [{ type: "select", id: "model", currentValue: "large" }];
    host.replies.set("set_config_option", { configOptions: options });
    const { connection } = await tauriConnection(host);
    expect(await connection.setConfigOption?.("model", "large")).toEqual(options);
    expect(host.calls).toContainEqual({
      command: "set_config_option",
      args: { configId: "model", value: "large" },
    });
  });

  test("cancel and withdrawing a held prompt are invoked", async () => {
    const host = new Host();
    host.replies.set("queue_remove", true);
    const { connection } = await tauriConnection(host);
    await connection.cancel();
    expect(await connection.queue?.remove("p1")).toBe(true);
    expect(host.calls.map((c) => c.command)).toEqual(["session", "cancel", "queue_remove"]);
    expect(host.calls[2]?.args).toEqual({ promptId: "p1" });
  });

  test("session updates and held prompts reach the client once it connects", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    const c = client();
    connection.connect(c);
    await tick();
    host.send({ type: "sessionUpdate", notification: { sessionId: "s1", update: {} } as never });
    host.send({ type: "queueChanged", sessionId: "s1", prompts: [] });
    expect(c.seen).toEqual([{ sessionId: "s1", update: {} }, []]);
  });

  test("a permission request is answered with the client's response under its id", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    connection.connect(client());
    await tick();
    host.send({ type: "requestPermission", id: 7, request: {} as never });
    await tick();
    expect(host.calls).toContainEqual({
      command: "answer",
      args: { id: 7, response: { outcome: { outcome: "selected", optionId: "allow" } } },
    });
  });

  test("an elicitation is answered with the client's response under its id", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    connection.connect(client());
    await tick();
    host.send({ type: "createElicitation", id: 2, request: {} as never });
    await tick();
    expect(host.calls).toContainEqual({
      command: "answer",
      args: { id: 2, response: { action: "decline" } },
    });
  });

  test("an ask the agent withdraws has its signal aborted, and only that ask", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    const signals = new Map<string, AbortSignal | undefined>();
    connection.connect(
      client({
        requestPermission: (_, signal) => {
          signals.set("permission", signal);
          return new Promise(() => {});
        },
        createElicitation: (_, signal) => {
          signals.set("elicitation", signal);
          return new Promise(() => {});
        },
      }),
    );
    await tick();
    host.send({ type: "requestPermission", id: 7, request: {} as never });
    host.send({ type: "createElicitation", id: 8, request: {} as never });

    host.send({ type: "withdrawn", id: 7 });

    expect(signals.get("permission")?.aborted).toBe(true);
    expect(signals.get("elicitation")?.aborted).toBe(false);
    host.send({ type: "withdrawn", id: 8 });
    expect(signals.get("elicitation")?.aborted).toBe(true);
  });

  test("an ask answered before it is withdrawn is left alone", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    let signal: AbortSignal | undefined;
    connection.connect(
      client({
        requestPermission: (_, given) => {
          signal = given;
          return Promise.resolve({ outcome: { outcome: "selected", optionId: "allow" } });
        },
      }),
    );
    await tick();
    host.send({ type: "requestPermission", id: 7, request: {} as never });
    await tick();

    host.send({ type: "withdrawn", id: 7 });

    expect(signal?.aborted).toBe(false);
  });

  test("the agent's sign-in status reaches the Chat", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    const statuses: unknown[] = [];
    connection.connect(client({ authStatus: (status) => statuses.push(status) }));
    await tick();
    host.send({ type: "authStatus", status: { state: "unauthenticated" } });
    expect(statuses).toEqual([{ state: "unauthenticated" }]);
  });

  test("the agent's end is told to the Chat", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    const ended: Array<string | null> = [];
    connection.connect(client({ closed: (error) => ended.push(error) }));
    await tick();
    host.send({ type: "closed", error: "claude exited" });
    expect(ended).toEqual(["claude exited"]);
  });

  test("the agent's end is shown as an error notice", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    const c = client();
    connection.connect(c);
    await tick();
    host.send({ type: "closed", error: "claude exited" });
    expect(c.seen).toEqual([
      {
        sessionId: "s1",
        update: {
          sessionUpdate: "notice",
          severity: "error",
          title: "The agent has stopped",
          description: "claude exited",
        },
      },
    ]);
  });

  test("messages after the client disconnects are not passed on", async () => {
    const host = new Host();
    const { connection } = await tauriConnection(host);
    const c = client();
    const stop = connection.connect(c);
    await tick();
    stop();
    host.send({ type: "queueChanged", sessionId: "s1", prompts: [] });
    expect(c.seen).toEqual([]);
  });
});

describe("signing in", () => {
  const METHODS = [
    { id: "claude-login", name: "Claude subscription", type: "terminal", args: ["--login"] },
  ];

  test("a session that could not open asks for sign-in with the agent's methods", async () => {
    const host = new Host();
    host.replies.set("session", {
      ...INFO,
      sessionId: "",
      signInRequired: true,
      authMethods: METHODS,
    });
    const { connection } = await tauriConnection(host);
    expect(connection.signInRequired).toBe(true);
    expect(connection.auth?.methods).toEqual(METHODS);
  });

  test("signing in opens the session, and the page is given its connection", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    host.replies.set("authenticate", { ...INFO, sessionId: "s2", signInRequired: false });
    const reopened: string[] = [];
    const { connection } = await tauriConnection(host, {
      onReopen: (next) => reopened.push(next.sessionId),
    });
    await connection.auth?.authenticate("claude-login");
    expect(host.calls).toContainEqual({
      command: "authenticate",
      args: { methodId: "claude-login" },
    });
    expect(reopened).toEqual(["s2"]);
  });

  test("a sign-in's _meta goes to the host with the method", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    host.replies.set("authenticate", { ...INFO, sessionId: "s2", signInRequired: false });
    const { connection } = await tauriConnection(host);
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
    host.replies.set("authenticate", new Promise((r) => (opened = r)));
    let reopened: V1Connection | null = null;
    const { connection } = await tauriConnection(host, {
      onReopen: (next) => (reopened = next),
    });
    const before = client();
    connection.connect(before);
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
    const after = client();
    (reopened as V1Connection | null)?.connect(after);
    expect(before.seen).toEqual([]);
    expect(after.seen).toEqual([commands]);
  });

  test("a sign-in that fails after the connection closed still leaves the Chat closed", async () => {
    const host = new Host();
    host.replies.set("session", { ...INFO, sessionId: "", signInRequired: true, authMethods: [] });
    let failed: (error: Error) => void = () => {};
    host.replies.set("authenticate", new Promise((_, reject) => (failed = reject)));
    const { connection } = await tauriConnection(host);
    const said: string[] = [];
    connection.connect(
      client({
        sessionUpdate: (n) => said.push((n.update as { sessionUpdate: string }).sessionUpdate),
        closed: () => said.push("closed"),
      }),
    );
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

  test("signing in again on an open session keeps its connection", async () => {
    const host = new Host();
    host.replies.set("authenticate", INFO);
    const reopened: string[] = [];
    const { connection } = await tauriConnection(host, {
      onReopen: (next) => reopened.push(next.sessionId),
    });
    await connection.auth?.authenticate("claude-login");
    expect(reopened).toEqual([]);
  });

  test("a terminal sign-in is run by the host, which says what to run when it could not", async () => {
    const host = new Host();
    host.replies.set("sign_in_terminal", "'adroit-chat' '--login'");
    expect(await terminalSignIn(host)({ id: "claude-login", name: "Claude" })).toBe(
      "'adroit-chat' '--login'",
    );
    expect(host.calls).toContainEqual({
      command: "sign_in_terminal",
      args: { methodId: "claude-login" },
    });
  });
});

describe("path completion", () => {
  test("asks the Rust side for the paths completing the query in the folder it names", async () => {
    const host = new Host();
    const items = [{ label: "main.ts", insertText: "@src/main.ts", kind: "file" }];
    host.replies.set("complete_path", items);
    const answer = await pathProvider(host, { root: "/work/app" }).complete("src/ma", {
      signal: new AbortController().signal,
    });
    expect(answer).toEqual(items);
    expect(host.calls).toContainEqual({
      command: "complete_path",
      args: { root: "/work/app", query: "src/ma", hidden: "typed" },
    });
  });

  test("asks for hidden files with the rest when told to", async () => {
    const host = new Host();
    host.replies.set("complete_path", []);
    await pathProvider(host, { root: "/work/app", hidden: "always" }).complete("", {
      signal: new AbortController().signal,
    });
    expect(host.calls).toContainEqual({
      command: "complete_path",
      args: { root: "/work/app", query: "", hidden: "always" },
    });
  });

  test("a stale query's answer is dropped", async () => {
    const host = new Host();
    host.replies.set("complete_path", [{ label: "a", insertText: "@a", kind: "file" }]);
    const stale = new AbortController();
    stale.abort();
    expect(
      await pathProvider(host, { root: "/work/app" }).complete("", { signal: stale.signal }),
    ).toEqual([]);
  });
});

describe("fileFinder", () => {
  test("asks the Rust side which paths are there, and for the files under the folder it names that a path ends with", async () => {
    const host = new Host();
    host.replies.set("existing_files", ["/work/app/a.ts"]);
    host.replies.set("find_files", ["/work/app/src/b.ts"]);
    const finder = fileFinder(host, { root: "/work/app" });
    expect(await finder.existing(["/work/app/a.ts", "/work/app/c.ts"])).toEqual(["/work/app/a.ts"]);
    expect(await finder.find("b.ts")).toEqual(["/work/app/src/b.ts"]);
    expect(host.calls.slice(-2)).toEqual([
      { command: "existing_files", args: { paths: ["/work/app/a.ts", "/work/app/c.ts"] } },
      { command: "find_files", args: { root: "/work/app", path: "b.ts" } },
    ]);
  });
});

describe("systemOpener", () => {
  test("asks the Rust side to open a file or a link", async () => {
    const host = new Host();
    const opener = systemOpener(host);
    await opener.openFile("/work/app/a.ts");
    await opener.openLink("https://example.com");
    expect(host.calls.slice(-2)).toEqual([
      { command: "open_location", args: { path: "/work/app/a.ts" } },
      { command: "open_link", args: { url: "https://example.com" } },
    ]);
  });
});

describe("images", () => {
  test("the files picked in the dialog come back as files, and those refused with why", async () => {
    const host = new Host();
    host.replies.set("pick_images", {
      images: [{ name: "shot.png", mimeType: "image/png", data: "AQID" }],
      refused: ["notes.pdf is not an image the agent can take: PNG, JPEG, GIF or WebP"],
    });
    const [file, refused] = await imagePicker(host)();
    expect(file instanceof File ? [file.name, file.type, file.size] : file).toEqual([
      "shot.png",
      "image/png",
      3,
    ]);
    expect(refused).toEqual({
      refused: "notes.pdf is not an image the agent can take: PNG, JPEG, GIF or WebP",
    });
  });

  test("an image is opened in a window by the Rust side", async () => {
    const host = new Host();
    await imageWindow(host)({ data: "AQID", mimeType: "image/png", source: "message" });
    expect(host.calls).toContainEqual({
      command: "open_image",
      args: { image: { data: "AQID", mimeType: "image/png", source: "message" } },
    });
  });
});

describe("systemImageActions", () => {
  const image = {
    data: "AQID",
    mimeType: "image/png",
    name: "shot.png",
    source: "message" as const,
  };

  test("asks the Rust side to open, reveal, share and copy an image", async () => {
    const host = new Host();
    host.replies.set("image_actions", { share: true });
    const actions = await systemImageActions(host);
    await actions.openWithApp?.(image);
    await actions.reveal?.(image);
    await actions.share?.(image, { x: 1, y: 2, width: 3, height: 4 } as DOMRect);
    await actions.copyImage?.({ width: 1, height: 1, rgba: new Uint8ClampedArray([1, 2, 3, 4]) });
    await actions.copyText?.("/a/b.png");
    expect(host.calls.slice(1)).toEqual([
      { command: "image_open", args: { image } },
      { command: "image_reveal", args: { image } },
      {
        command: "image_share",
        args: { image, anchor: { x: 1, y: 2, width: 3, height: 4 } },
      },
      { command: "copy_image", args: { width: 1, height: 1, rgba: "AQIDBA==" } },
      { command: "copy_text", args: { text: "/a/b.png" } },
    ]);
  });

  test("offers no share sheet where the system has none", async () => {
    const host = new Host();
    host.replies.set("image_actions", { share: false });
    expect((await systemImageActions(host)).share).toBeUndefined();
  });
});
