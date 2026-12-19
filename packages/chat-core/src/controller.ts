import type {
  ContentBlock,
  CreateElicitationResponse,
  RequestPermissionOutcome,
  UpdateSessionNotification,
} from "./acp.ts";
import { openAsks } from "./asks.ts";
import type {
  Abilities,
  AuthHandle,
  ChatConnection,
  EarlierHistory,
  McpChange,
} from "./connection.ts";
import { toldAfter } from "./earlier.ts";
import { type ChatError, chatError } from "./errors.ts";
import type { McpEvent } from "./mcp.ts";
import { type ChatEvent, isWorking, reduce } from "./reduce.ts";
import { type ChatState, initialState } from "./state.ts";

export type Listener = (state: ChatState) => void;

/**
 * The context a host gives a prompt as it is sent: text the agent reads with
 * it that is never the user's message, such as a reminder or the state of
 * the host. Asked once for each prompt the user sends.
 */
export type PromptContext = (prompt: ContentBlock[]) => readonly string[];

/**
 * Connects the Chat's state to one session: folds what the connection
 * delivers into the state, and carries the user's prompts and answers back.
 * It decides nothing the agent owns: prompts are sent as written and the
 * agent holds or inserts them; asks stay open until the user answers.
 */
export class ChatController {
  #state: ChatState;
  readonly #connection: ChatConnection;
  readonly #listeners = new Set<Listener>();
  readonly #asks = new Map<string, (answer: unknown) => void>();
  readonly #disconnect: () => void;
  readonly #closing = new AbortController();
  #next = 0;
  /**
   * What was told, kept while the connection may tell earlier history, to
   * fold again after it; none once nothing earlier is left.
   */
  #told: ChatEvent[] | null = null;
  /** A change was made since the MCP servers' reading under way was asked for. */
  #mcpOutdated = false;
  /** The runs of earlier history told, the latest first. */
  readonly #pages: UpdateSessionNotification[][] = [];

  /**
   * What the host gives each prompt to go with it, asked only where the
   * agent is given context (`abilities.context`).
   */
  promptContext: PromptContext | null = null;

  constructor(connection: ChatConnection) {
    this.#connection = connection;
    this.#state = initialState(connection.sessionId);
    if (connection.earlier) {
      this.#told = [];
      this.#state = reduce(this.#state, { type: "earlier-told", more: true });
    }
    this.#disconnect = connection.connect({
      sessionUpdate: (notification) =>
        this.#apply({ type: "update", notification, at: Date.now() }),
      requestPermission: (request, signal) =>
        this.#asked(
          signal,
          (id) => ({ type: "permission-asked", id, request, at: Date.now() }),
          (outcome) => ({ outcome: outcome as RequestPermissionOutcome }),
          { outcome: "cancelled" },
        ),
      createElicitation: (request, signal) =>
        this.#asked(
          signal,
          (id) => ({ type: "elicitation-asked", id, request, at: Date.now() }),
          (response) => response as CreateElicitationResponse,
          { action: "cancel" },
        ),
      queueChanged: (queue) => this.#apply({ type: "queue-changed", queue }),
      authStatus: (status) => this.#apply({ type: "auth-status", ...status }),
      closed: (error) => this.#closed(error),
    });
    if (connection.configOptions?.length) {
      this.#apply({
        type: "update",
        notification: {
          sessionId: connection.sessionId,
          update: {
            sessionUpdate: "config_option_update",
            configOptions: connection.configOptions,
          },
        },
      });
    }
    if (connection.signInRequired)
      this.#apply({ type: "sign-in-required", reason: "not_signed_in" });
  }

  get state(): ChatState {
    return this.#state;
  }

  /** Calls `listener` after every change; returns a function that stops it. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Aborted once nothing more will come of the session: its connection
   * closed, or the controller was let go of.
   */
  get closed(): AbortSignal {
    return this.#closing.signal;
  }

  /** Signing in to the agent, when it offers it. */
  get auth(): AuthHandle | undefined {
    return this.#connection.auth;
  }

  /** What the agent side offers besides ACP v2's core. */
  get abilities(): Abilities {
    return this.#connection.abilities ?? {};
  }

  /** Sends a prompt now, running or not; the agent decides when to insert it. */
  send(prompt: string | ContentBlock[]): void {
    const blocks: ContentBlock[] =
      typeof prompt === "string" ? [{ type: "text", text: prompt }] : prompt;
    this.#submit(this.#id("prompt"), blocks, crypto.randomUUID(), this.#contextOf(blocks));
  }

  /**
   * Withdraws a prompt the agent holds; it leaves the list once the agent
   * lets it go, and resolves whether it did. Nothing else is asked of the
   * prompt until the agent side answers.
   */
  async withdraw(id: string): Promise<boolean> {
    const held = this.#state.pending.find((p) => p.id === id && p.error === null);
    if (!held || held.asking || !this.#connection.withdraw) return false;
    this.#apply({ type: "prompt-withdraw-asked", id });
    const withdrawn = await this.#connection.withdraw(held.idempotencyKey).catch(() => false);
    this.#apply(
      withdrawn ? { type: "prompt-dismissed", id } : { type: "prompt-withdraw-refused", id },
    );
    return withdrawn;
  }

  /**
   * Asks the agent side to send a prompt it holds now, into the work under
   * way, or to hold it until the turn ends. It reads at once as the agent
   * honours what was asked, and goes back to how it was when the agent side kept it, no longer has it,
   * or failed. Nothing else is asked of the prompt until the agent side
   * answers.
   */
  async deliver(id: string, delivery: "now" | "later"): Promise<void> {
    const held = this.#state.pending.find((p) => p.id === id && p.error === null);
    if (!held || held.asking || !this.#connection.deliver) return;
    const honoured = delivery === "now" ? (this.abilities.delivery?.now ?? delivery) : delivery;
    this.#apply({ type: "prompt-delivery-asked", id, delivery: honoured });
    const outcome = await this.#connection
      .deliver(held.idempotencyKey, delivery)
      .catch(() => "kept" as const);
    const took = outcome === "changed" || outcome === "taken";
    this.#apply({
      type: "prompt-delivery-answered",
      id,
      delivery: took ? honoured : held.delivery,
    });
  }

  /** Sends a prompt the agent did not insert again, as the same submission. */
  retry(id: string): void {
    const failed = this.#state.pending.find((p) => p.id === id && p.error !== null);
    if (failed) this.#submit(failed.id, failed.prompt, failed.idempotencyKey, failed.context);
  }

  /** Forgets a prompt the agent did not insert. */
  dismiss(id: string): void {
    this.#apply({ type: "prompt-dismissed", id });
  }

  /**
   * Stops the session's work. ACP has the session's own permission requests
   * answered as cancelled, and leaves those of the sessions it started to them.
   */
  cancel(): void {
    this.#apply({ type: "cancel-requested" });
    for (const ask of openAsks(this.#state)) {
      if (ask.ask.type === "permission" && ask.ask.request.sessionId === this.#state.sessionId) {
        this.answerPermission(ask.id, null);
      }
    }
    void this.#connection.cancel();
  }

  /**
   * Answers a permission ask with an option, or cancels it with `null`. A
   * reason, such as what to do instead of what was rejected, goes with the
   * answer in `_meta.reason`, and to the agent as a prompt, since ACP has no
   * field of its own for it.
   */
  answerPermission(id: string, optionId: string | null, reason?: string): void {
    const said = reason?.trim() ? reason.trim() : null;
    const outcome: RequestPermissionOutcome =
      optionId === null
        ? { outcome: "cancelled" }
        : said
          ? { outcome: "selected", optionId, _meta: { reason: said } }
          : { outcome: "selected", optionId };
    if (!this.#asks.has(id)) return;
    this.#answer(id, outcome, { type: "permission-answered", id, outcome });
    if (optionId !== null && said) this.send(said);
  }

  answerElicitation(id: string, response: CreateElicitationResponse): void {
    this.#answer(id, response, { type: "elicitation-answered", id, response });
  }

  /** The connection can change the session's config options. */
  get canSetConfigOption(): boolean {
    return this.#connection.setConfigOption !== undefined;
  }

  /**
   * Sets the config option `configId` to `value`, running or not, as the
   * agent decides when a change takes effect. One change goes at a time;
   * the agent's answer stands as the options then are, and a refusal leaves
   * them as they were, with why.
   */
  setConfigOption(configId: string, value: string | boolean): void {
    const set = this.#connection.setConfigOption;
    if (!set || this.#state.configChange) return;
    const option = this.#state.configOptions.find((o) => o.configId === configId);
    if (option && option.currentValue === value) return;
    this.#apply({ type: "config-change-sent", configId, value });
    set.call(this.#connection, configId, value).then(
      (configOptions) => this.#apply({ type: "config-changed", configOptions }),
      (error: unknown) =>
        this.#apply({ type: "config-change-failed", configId, error: chatError(error) }),
    );
  }

  /** Lets go of why the last change to a config option did not take. */
  dismissConfigError(): void {
    this.#apply({ type: "config-error-dismissed" });
  }

  /** The connection can tell what fills the context window. */
  get canReadContext(): boolean {
    return this.#connection.readContext !== undefined;
  }

  /**
   * Reads what fills the context window into the state, running or not. One
   * reading goes at a time; one that failed says why.
   */
  readContext(): void {
    const read = this.#connection.readContext;
    if (!read || this.#state.breakdown?.reading) return;
    this.#apply({ type: "context-asked" });
    read.call(this.#connection).then(
      (breakdown) => this.#apply({ type: "context-told", breakdown }),
      (error: unknown) => this.#apply({ type: "context-failed", error: chatError(error) }),
    );
  }

  /** The connection tells the agent's MCP servers and changes them. */
  get canManageMcp(): boolean {
    return this.#connection.mcp !== undefined;
  }

  /** Reads the agent's MCP servers into the state, one reading at a time. */
  readMcp(): void {
    const { mcp } = this.#connection;
    if (!mcp || this.#state.mcp?.reading) return;
    this.#apply({ type: "mcp-asked" });
    this.#listMcp(mcp);
  }

  #listMcp(mcp: NonNullable<ChatConnection["mcp"]>): void {
    this.#mcpOutdated = false;
    const end = (event: McpEvent) => {
      if (this.#mcpOutdated) this.#listMcp(mcp);
      else this.#apply(event);
    };
    mcp.list().then(
      (servers) => end({ type: "mcp-told", servers }),
      (error: unknown) => end({ type: "mcp-failed", error: chatError(error) }),
    );
  }

  /**
   * Changes one MCP server, one change at a time, and reads them again
   * however it went: one that could not be made may still have moved it.
   */
  changeMcp(server: string, change: McpChange): void {
    const { mcp } = this.#connection;
    if (!mcp || this.#state.mcp?.changing) return;
    this.#apply({ type: "mcp-change-asked", server, action: change.action });
    mcp
      .change(server, change)
      .then(
        ({ signInUrl }) =>
          this.#apply({ type: "mcp-changed", server, signInUrl: signInUrl ?? null }),
        (error: unknown) =>
          this.#apply({ type: "mcp-change-failed", server, error: chatError(error) }),
      )
      .then(() => {
        this.#mcpOutdated = true;
        this.readMcp();
      });
  }

  /**
   * Signs in with a method the agent handles; a failure stays asked for, with
   * why. `apiKey`, for a method that {@link takesApiKey}, goes with the request
   * under `_meta["api-key"]` and is kept nowhere, not even in why it failed.
   */
  async signIn(methodId: string, { apiKey }: { apiKey?: string } = {}): Promise<void> {
    const auth = this.#connection.auth;
    if (!auth) return;
    try {
      await (apiKey === undefined
        ? auth.authenticate(methodId)
        : auth.authenticate(methodId, { "api-key": apiKey }));
      this.#apply({ type: "signed-in" });
    } catch (error) {
      const failed = chatError(error);
      this.#apply({
        type: "sign-in-failed",
        error: apiKey ? (withheld(failed, apiKey) as ChatError) : failed,
      });
    }
  }

  /** The user signed in elsewhere, as in a terminal the host opened. */
  signedIn(): void {
    this.#apply({ type: "signed-in" });
  }

  /** Sends the prompt that failed for want of sign-in again, under its own key. */
  retrySignedOut(): void {
    const retry = this.#state.retry;
    if (!retry) return;
    this.#apply({ type: "retry-done" });
    this.#submit(this.#id("prompt"), retry.prompt, retry.idempotencyKey, retry.context);
  }

  /** Lets the prompt that failed for want of sign-in go. */
  dismissRetry(): void {
    this.#apply({ type: "retry-done" });
  }

  /**
   * Asks the connection for the next run of the session's history before
   * what is shown, and folds it in above, as if told first. Asks once at a
   * time, and no more once the start was reached; one that failed says why,
   * and is asked again on the next call.
   */
  async loadEarlier(): Promise<void> {
    const earlier = this.#connection.earlier;
    const status = this.#state.earlier?.status;
    if (!earlier || !this.#told || status === "loading" || status === "start") return;
    this.#notify(reduce(this.#state, { type: "earlier-asked" }));
    let page: EarlierHistory;
    try {
      page = await earlier.call(this.#connection);
    } catch (error) {
      this.#notify(reduce(this.#state, { type: "earlier-failed", error: chatError(error) }));
      return;
    }
    this.#pages.push(page.updates);
    const folded = toldAfter(this.#state.sessionId, this.#pages, this.#told);
    this.#notify(reduce(folded, { type: "earlier-told", more: page.more }));
    if (!page.more) {
      this.#told = null;
      this.#pages.length = 0;
    }
  }

  /** Stops listening, and lets go of what the agent asked, so it waits on nothing. */
  dispose(): void {
    this.#closing.abort();
    this.#disconnect();
    this.#listeners.clear();
    this.#letGoOfAsks();
  }

  #letGoOfAsks(): void {
    for (const ask of openAsks(this.#state)) {
      if (ask.ask.type === "permission") this.answerPermission(ask.id, null);
      else this.answerElicitation(ask.id, { action: "cancel" });
    }
  }

  /**
   * Nothing more will come from the agent: what it asked is let go, as if
   * cancelled, and the work it was running ends as failed with why.
   */
  #closed(error: string | null): void {
    this.#closing.abort();
    this.#letGoOfAsks();
    const working = [this.#state, ...Object.values(this.#state.subagents)].filter(isWorking);
    for (const { sessionId } of working) {
      this.#apply({
        type: "update",
        notification: {
          sessionId,
          update: {
            sessionUpdate: "state_update",
            state: "idle",
            stopReason: "error",
            error: { code: -32603, message: error ?? "The agent has stopped" },
          } as never,
        },
      });
    }
    this.#apply({ type: "connection-closed" });
  }

  /**
   * Opens an ask until the user answers it or `signal` withdraws it. A
   * withdrawn ask stays in the transcript, closed, and is answered with
   * `cancelled`, as ACP has a client answer a request the agent cancelled,
   * rather than rejected: the SDK would send a rejection as an error.
   */
  #asked<T>(
    signal: AbortSignal | undefined,
    asked: (id: string) => ChatEvent,
    answered: (answer: unknown) => T,
    cancelled: unknown,
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      if (signal?.aborted) {
        resolve(answered(cancelled));
        return;
      }
      const id = this.#id("ask");
      const withdrawn = () => {
        if (!this.#asks.delete(id)) return;
        this.#apply({ type: "ask-withdrawn", id });
        resolve(answered(cancelled));
      };
      signal?.addEventListener("abort", withdrawn, { once: true });
      this.#asks.set(id, (answer) => {
        signal?.removeEventListener("abort", withdrawn);
        resolve(answered(answer));
      });
      this.#apply(asked(id));
    });
  }

  #answer(id: string, value: unknown, event: ChatEvent): void {
    const resolve = this.#asks.get(id);
    if (!resolve) return;
    this.#asks.delete(id);
    this.#apply(event);
    resolve(value);
  }

  /**
   * Sends a prompt to be taken into the work under way at its next step, as
   * a prompt written while the agent works is meant; an idle agent runs it at
   * once anyway.
   */
  #submit(
    id: string,
    prompt: ContentBlock[],
    idempotencyKey: string,
    context?: readonly string[],
  ): void {
    const delivery = this.abilities.delivery?.next ?? null;
    const given = context?.length ? { context } : {};
    this.#apply({
      type: "prompt-sent",
      id,
      prompt,
      idempotencyKey,
      at: Date.now(),
      delivery,
      ...given,
    });
    this.#connection.prompt({ prompt, idempotencyKey, delivery: "next", ...given }).then(
      (response) => {
        this.#apply({ type: "prompt-inserted", id, messageId: response.messageId, at: Date.now() });
        // Taken in by an agent now gone, it will never be answered.
        if (this.#closing.signal.aborted) this.#apply({ type: "connection-closed" });
      },
      (error: unknown) => this.#apply({ type: "prompt-failed", id, error: chatError(error) }),
    );
  }

  /** What the host gives `prompt` to go with it; none where the agent is given no context. */
  #contextOf(prompt: ContentBlock[]): readonly string[] | undefined {
    if (!this.abilities.context || !this.promptContext) return undefined;
    // A copy, so a list the host changes later is not what the prompt is sent again with.
    return [...this.promptContext(prompt)];
  }

  #apply(event: ChatEvent): void {
    this.#told?.push(event);
    this.#notify(reduce(this.#state, event));
  }

  #notify(state: ChatState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener(this.#state);
  }

  #id(prefix: string): string {
    return `${prefix}-${this.#next++}`;
  }
}

/** `value` with `secret` cut out of every string in it, however deep. */
function withheld(value: unknown, secret: string): unknown {
  if (typeof value === "string") return value.replaceAll(secret, "…");
  if (Array.isArray(value)) return value.map((v) => withheld(v, secret));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withheld(v, secret)]));
  }
  return value;
}
