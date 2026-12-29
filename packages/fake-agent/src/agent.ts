import { takesApiKey, UNREPORTED_WORK } from "@adroit-app/chat-core";
import type {
  Abilities,
  Activity,
  AuthHandle,
  BackgroundWork,
  Delivering,
  AuthStatus,
  SignInMethod,
  ChatClient,
  ChatConnection,
  ContentBlock,
  ContextBreakdown,
  McpHandle,
  McpServer,
  CreateElicitationRequest,
  DeliveryOutcome,
  PromptDelivery,
  PromptResponse,
  RequestPermissionRequest,
  SessionConfigOption,
  SessionUpdate,
  ToolCallContent,
  ToolKind,
  Usage,
} from "@adroit-app/chat-core";

/** `T` without `K`, kept a union when `T` is one. */
type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** One thing a scenario does. */
export type Step =
  /** An update sent as it is, to the session or to a subagent's. */
  | { type: "update"; update: SessionUpdate; session?: string }
  /** A message from the agent, streamed a few words at a time. */
  | { type: "say"; text: string; thought?: boolean; session?: string }
  /** A user message already in the session, as a replay tells it. */
  | { type: "user"; text: string }
  /** A tool call from pending to its end, with what it gave back. */
  | {
      type: "tool";
      title: string;
      kind: ToolKind;
      input?: unknown;
      output?: string;
      content?: ToolCallContent[];
      /** What the tool gave back, as the agent's own tool gave it. */
      rawOutput?: unknown;
      failed?: boolean;
      /** How long it runs, live. */
      ms?: number;
      session?: string;
      /** Left running when the scenario ends. */
      open?: boolean;
    }
  /** Foreground work starts. */
  | { type: "start"; session?: string; background?: BackgroundWork[] }
  /** Foreground work ends. */
  | {
      type: "stop";
      reason?: string;
      usage?: Usage;
      /** Why it failed: a JSON-RPC error, or its message alone, as an internal error. */
      error?: string | { code: number; message: string; data?: unknown };
      session?: string;
      /** What still runs in the background, as acp-adapter lists it with the state. */
      background?: BackgroundWork[];
    }
  /**
   * Tells what it is doing (`_acp-adapter/session/activity`), begun `ago` ms
   * before now; null once that is over.
   */
  | { type: "activity"; activity: Without<Activity, "startedAt"> | null; ago?: number }
  | { type: "wait"; ms: number }
  /** Asks the user's permission and, live, goes on with what the chosen option leads to. */
  | {
      type: "permission";
      request: Without<RequestPermissionRequest, "sessionId">;
      after?: Record<string, Step[]>;
      /** Asked alongside the steps after it, as parallel subagents ask: they do not wait for it. */
      concurrent?: boolean;
      /**
       * Stops waiting on it after this many ms, as when another client of the
       * session answered it, and goes on with the steps after it.
       */
      withdrawAfter?: number;
    }
  /** Asks the user to fill a form and, live, goes on once it is answered. */
  | { type: "elicitation"; request: Without<CreateElicitationRequest, "sessionId">; after?: Step[] }
  /** The user sends a prompt through the Chat. */
  | { type: "send"; text: string }
  /** The agent reaches its next step and takes in the prompts it was given to go next. */
  | { type: "next-step" }
  /** The user scrolls the transcript up to read. */
  | { type: "scroll-up" }
  /** The agent goes away: the connection to it closes. */
  | { type: "close" }
  /** The user is signed out: prompts fail for want of sign-in until they sign in again. */
  | { type: "sign-out" }
  /** The agent reports whether, and as whom, it is signed in (`auth/status_update`). */
  | ({ type: "auth-status" } & AuthStatus);

/** How a fake agent treats a prompt that arrives while it works. */
export type WhileWorking = "hold" | "take-in";

/** What the fake agent can ask of the page it plays in. */
export interface Driver {
  send(text: string): void;
  scrollUp(): void | Promise<void>;
}

export interface FakeAgentOptions {
  sessionId?: string;
  /** `live` waits as a real agent would; `instant` plays at once, stopping at the first ask. */
  pace?: "live" | "instant";
  whileWorking?: WhileWorking;
  /**
   * How long, in ms, it takes to take in a prompt sent while idle, as Claude
   * does with a session's first; at once by default. Played at once, such a
   * prompt is left not taken in.
   */
  takeIn?: number;
  /**
   * Begins a turn before it tells the prompt it took in, as acp-adapter
   * does; by default it tells the prompt first.
   */
  turnFirst?: boolean;
  /** What it does with a prompt the user sends; by default, it says it got it. */
  reply?: (text: string) => Step[];
  /** Sign-in: the ways it offers, and whether the session waits for one when it opens. */
  signIn?: { required?: boolean; methods: SignInMethod[] };
  /** The session's settings, as the response that opened it gives them. */
  configOptions?: SessionConfigOption[];
  /** Changes to its settings it refuses, with why, as an agent that cannot make them does. */
  configRefusals?: ConfigRefusal[];
  /**
   * How it delivers a prompt sent while it works, as acp-adapter would say:
   * it lists each it holds with its delivery and changes it when asked.
   */
  delivery?: Delivering;
  /** It is given a prompt's context, as acp-adapter says of Claude Code and Codex. */
  context?: boolean;
  /** What it says fills its context window, or why it cannot; unset, it has no such request. */
  breakdown?: ContextBreakdown | { refused: string };
  /**
   * The MCP servers it has, each changed when asked; unset, it has no such
   * request. One named in `refusals` takes no change, and says why. A
   * sign-in gives a page, and is over once an address is handed over.
   */
  mcp?: { servers: McpServer[]; refusals?: Record<string, string> };
}

/** MCP servers that stand as the changes asked of them leave them. */
function fakeMcp({ servers, refusals = {} }: NonNullable<FakeAgentOptions["mcp"]>): McpHandle {
  let now = servers;
  const stand = (name: string, status: McpServer["status"], actions: McpServer["actions"]) => {
    now = now.map((s) => {
      if (s.name !== name) return s;
      const { error: _, ...rest } = s;
      return { ...rest, status, actions: actions ?? [] };
    });
  };
  return {
    list: async () => now,
    change: async (name, change) => {
      const refused = refusals[name];
      if (refused) throw { code: -32603, message: "Internal error", data: refused };
      switch (change.action) {
        case "sign_in":
          return { signInUrl: `https://example.com/authorize?server=${name}` };
        case "disable":
          stand(name, "disabled", ["enable"]);
          break;
        case "sign_out":
          stand(name, "needs_sign_in", ["sign_in", "reconnect", "disable"]);
          break;
        default:
          stand(name, "connected", ["reconnect", "disable"]);
      }
      return {};
    },
  };
}

/** A change to a setting the fake agent refuses. */
export interface ConfigRefusal {
  configId: string;
  value: string | boolean;
  reason: string;
}

class Stopped extends Error {}

/** A scripted ACP agent the Chat can be connected to in place of a real one. */
export class FakeAgent implements ChatConnection {
  readonly sessionId: string;
  readonly pace: "live" | "instant";
  driver: Driver | null = null;
  #client: ChatClient | null = null;
  #working = false;
  /** What it last listed as running in the background. */
  #background: BackgroundWork[] = [];
  #generation = 0;
  #held: Array<{
    prompt: ContentBlock[];
    idempotencyKey: string;
    delivery: PromptDelivery;
    resolve: (r: PromptResponse) => void;
    reject: (e: unknown) => void;
  }> = [];
  #serial = 0;
  readonly #whileWorking: WhileWorking;
  readonly #takeIn: number | undefined;
  readonly #turnFirst: boolean;
  readonly #reply: (text: string) => Step[];
  readonly #delivering: Delivering | undefined;
  readonly abilities: Abilities;
  readonly deliver?: (idempotencyKey: string, delivery: PromptDelivery) => Promise<DeliveryOutcome>;
  readonly readContext?: () => Promise<ContextBreakdown>;
  readonly mcp?: McpHandle;
  readonly signInRequired: boolean;
  readonly configOptions?: SessionConfigOption[];
  readonly auth?: AuthHandle;
  /** Each sign-in it was asked for, with the `_meta` it came with. */
  readonly signIns: Array<{ methodId: string; meta?: Record<string, unknown> }> = [];
  /** The context each prompt it was sent came with, for one that is given context. */
  readonly contexts: Array<readonly string[]> = [];
  #signedOut: boolean;
  #settings: SessionConfigOption[];
  readonly #refusals: ConfigRefusal[];

  constructor(options: FakeAgentOptions = {}) {
    this.sessionId = options.sessionId ?? "fake-session";
    this.pace = options.pace ?? "live";
    this.#whileWorking = options.whileWorking ?? "hold";
    this.#takeIn = options.takeIn;
    this.#turnFirst = options.turnFirst === true;
    this.signInRequired = options.signIn?.required === true;
    if (options.configOptions) this.configOptions = options.configOptions;
    this.#settings = options.configOptions ?? [];
    this.#refusals = options.configRefusals ?? [];
    this.abilities = {
      ...(this.#whileWorking === "hold" ? { withdraw: true } : {}),
      ...(options.delivery ? { delivery: options.delivery } : {}),
      ...(options.context ? { context: true } : {}),
    };
    this.#delivering = options.delivery;
    if (options.delivery) this.deliver = (key, delivery) => this.#deliver(key, delivery);
    const { breakdown } = options;
    if (breakdown) {
      this.readContext = async () => {
        if (this.pace === "live") await new Promise((resolve) => setTimeout(resolve, 400));
        if ("refused" in breakdown) throw { code: -32603, message: breakdown.refused };
        return breakdown;
      };
    }
    if (options.mcp) this.mcp = fakeMcp(options.mcp);
    this.#signedOut = this.signInRequired;
    if (options.signIn) {
      this.auth = {
        methods: options.signIn.methods,
        authenticate: async (methodId, meta) => {
          this.signIns.push({ methodId, ...(meta ? { meta } : {}) });
          const method = options.signIn?.methods.find((m) => m.id === methodId);
          if (method && takesApiKey(method) && typeof meta?.["api-key"] !== "string") {
            throw { code: -32000, message: "An API key is required" };
          }
          this.#signedOut = false;
        },
      };
    }
    this.#reply =
      options.reply ??
      ((text) => [
        {
          type: "say",
          text: `You said: *${text.split("\n")[0]}*. This is a fake agent; it only answers.`,
        },
      ]);
  }

  connect(client: ChatClient): () => void {
    this.#client = client;
    return () => {
      if (this.#client === client) this.#client = null;
    };
  }

  prompt(request: {
    prompt: ContentBlock[];
    idempotencyKey: string;
    delivery?: PromptDelivery;
    context?: readonly string[];
  }): Promise<PromptResponse> {
    if (request.context?.length) this.contexts.push(request.context);
    if (this.#signedOut) {
      return Promise.reject({ code: -32000, message: "Authentication required" });
    }
    if (this.#working && this.#whileWorking === "hold") {
      return new Promise((resolve, reject) => {
        this.#held.push({
          prompt: request.prompt,
          idempotencyKey: request.idempotencyKey,
          delivery: this.#honoured(request.delivery ?? "later"),
          resolve,
          reject,
        });
        this.#listQueue();
      });
    }
    const takeIn = this.#takeIn;
    if (takeIn !== undefined) {
      return new Promise((resolve, reject) => {
        this.#held.push({
          prompt: request.prompt,
          idempotencyKey: request.idempotencyKey,
          delivery: "later",
          resolve,
          reject,
        });
        if (this.pace === "instant") return;
        setTimeout(() => {
          // A prompt held behind one already answering waits for that turn's end.
          if (!this.#working) this.#release();
        }, takeIn);
      });
    }
    if (this.#working) return Promise.resolve({ messageId: this.#insert(request.prompt) });
    return Promise.resolve({ messageId: this.#take(request.prompt) });
  }

  /**
   * Sets one of its settings, after a moment when live. A value it refuses,
   * or one the option does not list, is refused with `-32602`, as ACP has an
   * agent refuse it, and the settings stay as they were.
   */
  async setConfigOption(configId: string, value: string | boolean): Promise<SessionConfigOption[]> {
    if (this.pace === "live") await new Promise((resolve) => setTimeout(resolve, 600));
    const refused = this.#refusals.find((r) => r.configId === configId && r.value === value);
    if (refused) throw { code: -32602, message: refused.reason };
    const option = this.#settings.find((o) => o.configId === configId);
    if (!option || !offers(option, value)) {
      throw { code: -32602, message: `${configId} takes no such value` };
    }
    this.#settings = this.#settings.map((o) =>
      o === option ? ({ ...o, currentValue: value } as SessionConfigOption) : o,
    );
    return this.#settings;
  }

  /**
   * Gives back a prompt it holds. Its request is left unanswered: the Chat
   * that took it back waits on it no longer.
   */
  async withdraw(idempotencyKey: string): Promise<boolean> {
    const held = this.#held.find((h) => h.idempotencyKey === idempotencyKey);
    if (!held || !this.#givesBack(held)) return false;
    this.#held = this.#held.filter((h) => h !== held);
    this.#listQueue();
    return true;
  }

  /**
   * Takes a prompt it holds in at once, after a moment when live, when asked
   * to send it now and it honours that; it holds every other one until the
   * turn ends anyway, listed as it was asked to go. One it was given and
   * cannot give back it keeps as it was.
   */
  async #deliver(idempotencyKey: string, delivery: PromptDelivery): Promise<DeliveryOutcome> {
    if (this.pace === "live") await new Promise((resolve) => setTimeout(resolve, 600));
    const held = this.#held.find((h) => h.idempotencyKey === idempotencyKey);
    if (!held) return "absent";
    if (!this.#givesBack(held)) return "kept";
    const honoured = this.#honoured(delivery);
    if (honoured === "now" && this.#working) {
      this.#held = this.#held.filter((h) => h !== held);
      held.resolve({ messageId: this.#insert(held.prompt) });
    } else {
      held.delivery = honoured;
      // Those given to it go ahead of those it holds, as acp-adapter lists them.
      this.#held = [
        ...this.#held.filter((h) => h.delivery !== "later"),
        ...this.#held.filter((h) => h.delivery === "later"),
      ];
    }
    this.#listQueue();
    return "changed";
  }

  #honoured(delivery: PromptDelivery): PromptDelivery {
    const delivering = this.#delivering;
    if (!delivering || delivery === "later") return "later";
    return delivering[delivery];
  }

  /** One still held can always be had back; one it was given, only if it gives those back. */
  #givesBack(held: { delivery: PromptDelivery }): boolean {
    return held.delivery === "later" || this.#delivering?.recall !== false;
  }

  #listQueue(): void {
    if (!this.#delivering) return;
    this.#client?.queueChanged?.(
      this.#held.map((h) => ({ idempotencyKey: h.idempotencyKey, delivery: h.delivery })),
    );
  }

  async cancel(): Promise<void> {
    this.#generation++;
    for (const held of this.#held.splice(0)) {
      held.reject({ code: -32800, message: "Request cancelled" });
    }
    this.#listQueue();
    if (this.#working) {
      this.#working = false;
      this.#send({ sessionUpdate: "state_update", state: "idle", stopReason: "cancelled" });
      return;
    }
    // As acp-adapter: what it lost track of stays listed.
    const left = this.#background.filter(
      (w) => !("reason" in w && w.type === UNREPORTED_WORK && w.reason === "native_running"),
    );
    if (left.length === this.#background.length) return;
    this.#background = left;
    this.#send({ sessionUpdate: "state_update", state: "idle", background: left } as SessionUpdate);
  }

  /** Plays `steps`; resolves when they are played or the work is cancelled. */
  async play(steps: Step[]): Promise<void> {
    const generation = this.#generation;
    try {
      await this.#run(steps, generation);
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
    }
  }

  /** Takes `prompt` in while idle, begins its turn and answers it; the id it gave the prompt. */
  #take(prompt: ContentBlock[]): string {
    if (!this.#turnFirst) {
      const messageId = this.#insert(prompt);
      void this.#answer(prompt, true);
      return messageId;
    }
    this.#working = true;
    this.#send({ sessionUpdate: "state_update", state: "running" });
    const messageId = this.#insert(prompt);
    void this.#answer(prompt, false);
    return messageId;
  }

  async #answer(prompt: ContentBlock[], begin: boolean): Promise<void> {
    const text = prompt
      .map((b) => (b.type === "text" ? (b as { text: string }).text : ""))
      .join("");
    await this.play([
      ...(begin ? [{ type: "start" } as const] : []),
      ...this.#reply(text),
      { type: "stop", reason: "end_turn" },
    ]);
  }

  #insert(prompt: ContentBlock[]): string {
    const messageId = this.#id("user");
    this.#send({ sessionUpdate: "user_message", messageId, content: prompt });
    return messageId;
  }

  async #run(steps: Step[], generation: number): Promise<void> {
    for (const step of steps) {
      if (generation !== this.#generation) throw new Stopped();
      await this.#step(step, generation);
    }
  }

  async #step(step: Step, generation: number): Promise<void> {
    switch (step.type) {
      case "update":
        this.#send(step.update, step.session);
        return;
      case "user":
        this.#insert([{ type: "text", text: step.text }]);
        return;
      case "say": {
        const messageId = this.#id(step.thought ? "thought" : "msg");
        const tag = step.thought ? "agent_thought_chunk" : "agent_message_chunk";
        for (const chunk of chunks(step.text)) {
          this.#send(
            {
              sessionUpdate: tag,
              messageId,
              content: { type: "text", text: chunk },
            } as SessionUpdate,
            step.session,
          );
          await this.#wait(18 + Math.random() * 30, generation);
        }
        return;
      }
      case "tool": {
        const toolCallId = this.#id("call");
        this.#send(
          {
            sessionUpdate: "tool_call_update",
            toolCallId,
            title: step.title,
            kind: step.kind,
            status: "pending",
            ...(step.input !== undefined ? { rawInput: step.input } : {}),
          },
          step.session,
        );
        await this.#wait(120, generation);
        this.#send(
          { sessionUpdate: "tool_call_update", toolCallId, status: "in_progress" },
          step.session,
        );
        if (step.open) return;
        await this.#wait(step.ms ?? 500, generation);
        const content: ToolCallContent[] = [
          ...(step.output !== undefined
            ? [{ type: "content" as const, content: { type: "text" as const, text: step.output } }]
            : []),
          ...(step.content ?? []),
        ];
        this.#send(
          {
            sessionUpdate: "tool_call_update",
            toolCallId,
            status: step.failed ? "failed" : "completed",
            ...(content.length > 0 ? { content } : {}),
            ...(step.rawOutput !== undefined ? { rawOutput: step.rawOutput } : {}),
          },
          step.session,
        );
        return;
      }
      case "start":
        if (!step.session) this.#working = true;
        if (!step.session && step.background) this.#background = step.background;
        this.#send(
          {
            sessionUpdate: "state_update",
            state: "running",
            ...(step.background ? { background: step.background } : {}),
          } as SessionUpdate,
          step.session,
        );
        return;
      case "stop": {
        if (!step.session && step.background) this.#background = step.background;
        this.#send(
          {
            sessionUpdate: "state_update",
            state: "idle",
            stopReason: step.reason ?? "end_turn",
            ...(step.background ? { background: step.background } : {}),
            ...(step.usage ? { usage: step.usage } : {}),
            ...(step.error
              ? {
                  error:
                    typeof step.error === "string"
                      ? { code: -32603, message: step.error }
                      : step.error,
                }
              : {}),
          } as SessionUpdate,
          step.session,
        );
        if (!step.session) {
          this.#working = false;
          this.#release();
        }
        return;
      }
      case "activity":
        this.#client?.activityChanged?.(
          step.activity && { ...step.activity, startedAt: Date.now() - (step.ago ?? 0) },
        );
        return;
      case "wait":
        await this.#wait(step.ms, generation);
        return;
      case "permission": {
        const client = this.#client;
        if (!client) return;
        const withdraw = new AbortController();
        const answered = client.requestPermission(
          { ...step.request, sessionId: this.sessionId },
          withdraw.signal,
        );
        if (step.withdrawAfter !== undefined) {
          await this.#wait(step.withdrawAfter, generation);
          withdraw.abort();
          return;
        }
        if (step.concurrent) return;
        if (this.pace === "instant") throw new Stopped();
        const response = await answered;
        const outcome = response.outcome as { outcome: string; optionId?: string };
        const next = outcome.optionId ? step.after?.[outcome.optionId] : undefined;
        if (next) await this.#run(next, generation);
        return;
      }
      case "elicitation": {
        const client = this.#client;
        if (!client) return;
        const answered = client.createElicitation({
          ...step.request,
          sessionId: this.sessionId,
        } as CreateElicitationRequest);
        if (this.pace === "instant") throw new Stopped();
        await answered;
        if (step.after) await this.#run(step.after, generation);
        return;
      }
      case "send":
        this.driver?.send(step.text);
        await this.#wait(0, generation);
        return;
      case "next-step": {
        const next = this.#held.filter((h) => h.delivery === "next");
        if (next.length === 0) return;
        this.#held = this.#held.filter((h) => h.delivery !== "next");
        this.#listQueue();
        for (const held of next) held.resolve({ messageId: this.#insert(held.prompt) });
        return;
      }
      case "scroll-up":
        await this.driver?.scrollUp();
        await this.#wait(50, generation);
        return;
      case "close":
        this.#client?.closed?.(null);
        return;
      case "sign-out":
        this.#signedOut = true;
        return;
      case "auth-status": {
        const { type: _, ...status } = step;
        this.#client?.authStatus?.(status);
        return;
      }
    }
  }

  /** Inserts the prompts held while working, oldest first, and answers the first. */
  #release(): void {
    const held = this.#held.shift();
    if (!held) return;
    this.#listQueue();
    held.resolve({ messageId: this.#take(held.prompt) });
  }

  #send(update: SessionUpdate, session?: string): void {
    this.#client?.sessionUpdate({ sessionId: session ?? this.sessionId, update });
  }

  #id(prefix: string): string {
    return `${prefix}-${this.#serial++}`;
  }

  #wait(ms: number, generation: number): Promise<void> {
    if (this.pace === "instant") return Promise.resolve();
    return new Promise((resolve, reject) =>
      setTimeout(() => (generation === this.#generation ? resolve() : reject(new Stopped())), ms),
    );
  }
}

/** Whether `option` can take `value`: one of its listed values, or true or false for a boolean. */
function offers(option: SessionConfigOption, value: string | boolean): boolean {
  if (option.type === "boolean") return typeof value === "boolean";
  if (option.type !== "select") return false;
  const select = option as Extract<SessionConfigOption, { type: "select" }>;
  return select.options
    .flatMap((o) => ("options" in o ? o.options : [o]))
    .some((c) => c.value === value);
}

/** `text` in the pieces a model streams it in: a few words at a time, whitespace kept. */
export function chunks(text: string): string[] {
  const words = text.match(/\S+\s*|\s+/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 3) out.push(words.slice(i, i + 3).join(""));
  return out;
}
