import { describe, expect, test } from "vitest";
import type { PromptResponse, UpdateSessionNotification } from "./acp.ts";
import type { AuthHandle, ChatClient, ChatConnection } from "./connection.ts";
import { ChatController } from "./controller.ts";
import { reduce } from "./reduce.ts";
import { AUTH_REQUIRED, initialState, takesApiKey } from "./state.ts";

const METHODS = [
  { id: "claude-login", name: "Log in with Claude", type: "terminal", args: ["auth", "login"] },
  { id: "api-key", name: "Use an API key" },
  { id: "gemini-api-key", name: "Gemini API key", _meta: { "api-key": { provider: "google" } } },
];

/** A connection whose agent side, and sign-in, the test plays by hand. */
class Wire implements ChatConnection {
  readonly sessionId = "s1";
  readonly signInRequired: boolean;
  client: ChatClient | null = null;
  prompts: Array<{
    prompt: unknown;
    idempotencyKey: string;
    resolve: (r: PromptResponse) => void;
    reject: (e: unknown) => void;
  }> = [];
  signedIn: string[] = [];
  metas: Array<Record<string, unknown> | undefined> = [];
  refuse: string | null = null;
  refusalData: unknown = undefined;
  readonly auth: AuthHandle = {
    methods: METHODS,
    authenticate: (methodId, meta) => {
      this.metas.push(meta);
      if (this.refuse !== null)
        return Promise.reject({ code: -32603, message: this.refuse, data: this.refusalData });
      this.signedIn.push(methodId);
      return Promise.resolve();
    },
  };

  constructor(signInRequired = false) {
    this.signInRequired = signInRequired;
  }

  prompt(request: { prompt: never[]; idempotencyKey: string }): Promise<PromptResponse> {
    return new Promise((resolve, reject) => {
      this.prompts.push({ ...request, resolve, reject });
    });
  }

  cancel(): Promise<void> {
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

describe("sign-in", () => {
  test("a session that could not open for want of sign-in starts asking for it", () => {
    const chat = new ChatController(new Wire(true));
    expect(chat.state.signIn).toEqual({ reason: "not_signed_in", retry: null, error: null });
  });

  test("a method the agent handles signs in through the connection", async () => {
    const wire = new Wire(true);
    const chat = new ChatController(wire);
    await chat.signIn("api-key");
    expect(wire.signedIn).toEqual(["api-key"]);
    expect(chat.state.signIn).toBeNull();
  });

  test("a failed sign-in stays asked for, with why", async () => {
    const wire = new Wire(true);
    wire.refuse = "wrong key";
    const chat = new ChatController(wire);
    await chat.signIn("api-key");
    expect(chat.state.signIn).toMatchObject({
      reason: "not_signed_in",
      error: { summary: "wrong key" },
    });
  });

  test("a turn that fails for want of sign-in is recorded so, and asks for sign-in", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    chat.send("hello");
    wire.prompts[0]?.resolve({ messageId: "m1" });
    await settle();
    wire.update({ sessionUpdate: "state_update", state: "running" });
    wire.update({
      sessionUpdate: "state_update",
      state: "idle",
      stopReason: "error",
      error: { code: AUTH_REQUIRED, message: "Authentication required" },
    } as never);

    const turn = chat.state.entries.find((e) => e.kind === "turn");
    expect(turn).toMatchObject({
      outcome: "failed",
      error: { summary: "Sign-in required", code: AUTH_REQUIRED },
    });
    expect(chat.state.signIn).toMatchObject({
      reason: "signed_out",
      retry: { prompt: [{ type: "text", text: "hello" }] },
    });
  });

  test("after signing in, the prompt is offered again under its own key", async () => {
    const wire = new Wire();
    const chat = new ChatController(wire);
    chat.send("hello");
    const key = wire.prompts[0]?.idempotencyKey;
    wire.prompts[0]?.reject({ code: AUTH_REQUIRED, message: "Authentication required" });
    await settle();
    expect(chat.state.signIn?.reason).toBe("signed_out");

    await chat.signIn("api-key");
    expect(chat.state.retry?.idempotencyKey).toBe(key);
    chat.retrySignedOut();

    expect(wire.prompts[1]?.idempotencyKey).toBe(key);
    expect(chat.state.retry).toBeNull();
  });

  test("a method the agent handles is sent with no _meta when given no key", async () => {
    const wire = new Wire(true);
    const chat = new ChatController(wire);
    await chat.signIn("api-key");
    expect(wire.metas).toEqual([undefined]);
  });

  test("an API key goes with the sign-in under _meta's api-key", async () => {
    const wire = new Wire(true);
    const chat = new ChatController(wire);
    await chat.signIn("gemini-api-key", { apiKey: "AIza-secret" });
    expect(wire.signedIn).toEqual(["gemini-api-key"]);
    expect(wire.metas).toEqual([{ "api-key": "AIza-secret" }]);
    expect(chat.state.signIn).toBeNull();
  });

  test("the API key is kept nowhere in the state, signed in or refused", async () => {
    const wire = new Wire(true);
    wire.refuse = "invalid key";
    const chat = new ChatController(wire);
    await chat.signIn("gemini-api-key", { apiKey: "AIza-secret" });
    expect(JSON.stringify(chat.state)).not.toContain("AIza-secret");

    wire.refuse = null;
    await chat.signIn("gemini-api-key", { apiKey: "AIza-secret" });
    expect(JSON.stringify(chat.state)).not.toContain("AIza-secret");
  });

  test("an agent's refusal that repeats the API key is shown without it", async () => {
    const wire = new Wire(true);
    wire.refuse = "API key AIza-secret is not valid";
    const chat = new ChatController(wire);
    await chat.signIn("gemini-api-key", { apiKey: "AIza-secret" });
    expect(chat.state.signIn?.error?.summary).toBe("API key … is not valid");
  });

  test("an agent's refusal whose details repeat the API key is shown without it", async () => {
    const wire = new Wire(true);
    wire.refuse = "Invalid argument";
    wire.refusalData = { reason: "AIza-secret was refused", got: ["AIza-secret"] };
    const chat = new ChatController(wire);
    await chat.signIn("gemini-api-key", { apiKey: "AIza-secret" });
    expect(chat.state.signIn?.error).toMatchObject({
      summary: "… was refused",
      data: { reason: "… was refused", got: ["…"] },
    });
    expect(JSON.stringify(chat.state)).not.toContain("AIza-secret");
  });

  test("signing in elsewhere, as in a terminal, is confirmed by the user", () => {
    const chat = new ChatController(new Wire(true));
    chat.signedIn();
    expect(chat.state.signIn).toBeNull();
  });
});

describe("the account", () => {
  test("is shown signed in with the active account's label", () => {
    const state = reduce(initialState("s1"), {
      type: "auth-status",
      state: "authenticated",
      accounts: [
        { label: "work", active: false },
        { label: "me@example.com", active: true },
      ],
    });
    expect(state.account).toEqual({ signedIn: true, label: "me@example.com" });
  });

  test("is shown signed out as soon as the agent says so", () => {
    const state = reduce(initialState("s1"), { type: "auth-status", state: "unauthenticated" });
    expect(state.account).toEqual({ signedIn: false, label: null });
  });
});

describe("a method that takes an API key", () => {
  test("is one whose _meta names an api-key", () => {
    expect(
      takesApiKey({ id: "k", name: "Key", _meta: { "api-key": { provider: "google" } } }),
    ).toBe(true);
  });

  test("is not one without _meta, or whose _meta names something else", () => {
    expect(takesApiKey({ id: "login", name: "Log in" })).toBe(false);
    expect(takesApiKey({ id: "login", name: "Log in", _meta: null })).toBe(false);
    expect(
      takesApiKey({ id: "gw", name: "Gateway", _meta: { gateway: { protocol: "google" } } }),
    ).toBe(false);
  });

  test("is not one run in a terminal, which the agent is not given", () => {
    expect(takesApiKey({ id: "t", name: "T", type: "terminal", _meta: { "api-key": {} } })).toBe(
      false,
    );
  });
});
