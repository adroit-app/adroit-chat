import type { SignInMethod } from "./state.ts";
import type {
  ContentBlock,
  CreateElicitationRequest,
  CreateElicitationResponse,
  PromptResponse,
  SessionConfigOption,
  RequestPermissionRequest,
  RequestPermissionResponse,
  ToolKind,
  UpdateSessionNotification,
} from "./acp.ts";

/** What an agent side offers besides ACP v2's core, which the Chat shows controls for. */
export interface Abilities {
  /**
   * A prompt sent and not yet taken in can be withdrawn: one still held, and
   * one given to the agent when `delivery.recall` says it gives it back.
   */
  withdraw?: boolean;
  /** How the agent side delivers a prompt sent during a turn, and can change it (`deliver`). */
  delivery?: Delivering;
  /**
   * The agent is given a prompt's context, text that goes with the prompt
   * and is never the user's message, as acp-adapter says in `initialize`
   * (`_meta.acpAdapter.context`).
   */
  context?: boolean;
}

/**
 * What the agent delivers a prompt asking for each delivery as, as
 * acp-adapter's `initialize` says: one it does not honour goes as the one it
 * does, at worst `later`. `recall`: the agent gives back a prompt it was
 * given and has not taken in, so that prompt can still be changed or
 * withdrawn.
 */
export interface Delivering {
  now: PromptDelivery;
  next: PromptDelivery;
  recall: boolean;
}

/** A prompt the agent side queues, as it last listed it. */
export interface QueuedPrompt {
  idempotencyKey: string;
  /** How it reaches the agent, as the agent honours it. */
  delivery: PromptDelivery;
}

/**
 * How a prompt sent during a turn reaches the agent: `now` ends the turn at
 * its next step and starts one with it, `next` is taken into the turn at its
 * next step, `later` waits for the turn to end.
 */
export type PromptDelivery = "now" | "next" | "later";

/**
 * How the agent side answered a change of delivery: `changed` it now goes as
 * asked, `taken` the agent already took it in, `kept` it could not be given
 * back and stays as it was, `absent` it is no longer queued.
 */
export type DeliveryOutcome = "changed" | "taken" | "kept" | "absent";

/** Signing in to the agent, when it can ask for it. */
export interface AuthHandle {
  /** The ways to sign in the agent offers (ACP's `authMethods`). */
  readonly methods: SignInMethod[];
  /**
   * ACP's `authenticate` (`auth/login` on v2) with a method the agent handles
   * itself, and the request's `_meta` when there is one. `_meta` may hold a
   * secret the user typed: send it with this request and keep it nowhere.
   */
  authenticate(methodId: string, meta?: Record<string, unknown>): Promise<void>;
}

/**
 * What the Chat calls on the agent's side of one ACP session, in ACP v2's
 * terms. A host builds it from its ACP connection: `prompt` and `cancel` are
 * `session/prompt` and `session/cancel` for `sessionId`. An agent that speaks
 * v1 is reached through `fromV1`.
 */
export interface ChatConnection {
  readonly sessionId: string;
  readonly abilities?: Abilities;
  /** The session could not open until the user signs in. */
  readonly signInRequired?: boolean;
  /** Signing in, when the agent side offers it. */
  readonly auth?: AuthHandle;
  /**
   * What a prompt may carry besides text, as the agent said in `initialize`
   * (ACP's prompt capabilities): images only when `image` is true.
   */
  readonly promptCapabilities?: PromptCapabilities;
  /** The session's settings (ACP's config options) as the response that opened it gave them. */
  readonly configOptions?: SessionConfigOption[];
  /**
   * Sends a prompt. Resolves with the user message's id once the agent has
   * inserted it, which may wait until work running ends; rejects with the
   * JSON-RPC error when the agent did not insert it.
   */
  prompt(request: {
    prompt: ContentBlock[];
    idempotencyKey: string;
    /** How it reaches the agent if a turn runs, where the agent side delivers per prompt. */
    delivery?: PromptDelivery;
    /**
     * Text the agent is given with the prompt, never as the user's message,
     * where `abilities.context` says it is; kept with the prompt until it
     * reaches the agent.
     */
    context?: readonly string[];
  }): Promise<PromptResponse>;
  /** Asks the agent to stop the foreground work and drop the prompts it holds. */
  cancel(): Promise<void>;
  /** Withdraws a prompt not yet taken in; resolves whether it was. */
  withdraw?(idempotencyKey: string): Promise<boolean>;
  /** Changes how a prompt not yet taken in reaches the agent. */
  deliver?(idempotencyKey: string, delivery: PromptDelivery): Promise<DeliveryOutcome>;
  /**
   * Renames the session (`session/set_title`), when the agent can; the agent
   * then reports the title it took.
   */
  setTitle?(title: string): Promise<void>;
  /**
   * Sets one of the session's config options to a value id, or to true or
   * false (`session/set_config_option`), when the agent side can. Resolves
   * with every option as the agent then has them; rejects with the
   * JSON-RPC error when the agent refused the change.
   */
  setConfigOption?(configId: string, value: string | boolean): Promise<SessionConfigOption[]>;
  /**
   * Reads what fills the session's context window, running or not, when the
   * agent side can tell; rejects with the JSON-RPC error when it could not.
   */
  readContext?(): Promise<ContextBreakdown>;
  /** The MCP servers of the session's agent, when the agent side tells and changes them. */
  readonly mcp?: McpHandle;
  /**
   * Tells the session's history from before what the connection has told
   * through `connect`, when the host holds it, a run at a time: the next
   * older run on each call, in the order the agent told it, and whether
   * anything is older still. Asked only as the user reads back to it, one
   * call at a time, and never again once nothing older is left.
   */
  earlier?(): Promise<EarlierHistory>;
  /**
   * Routes the agent's calls on this session, and on the subagent sessions
   * it owns, to `client` until the returned function is called. A host that
   * resumes the session replays its history through the same client.
   */
  connect(client: ChatClient): () => void;
}

/** Reads the agent's MCP servers and changes one, running or not; each rejects with the JSON-RPC error. */
export interface McpHandle {
  list(): Promise<McpServer[]>;
  /** Resolves once it is made; a sign-in, with the page the user goes on at when it needs one. */
  change(server: string, change: McpChange): Promise<{ signInUrl?: string | null }>;
}

/** An MCP server, as the agent has it. */
export interface McpServer {
  /** The agent's name for it, which a change names it by. */
  name: string;
  status: "connected" | "connecting" | "needs_sign_in" | "failed" | "disabled" | "unknown";
  /** Why it failed. */
  error?: string | null;
  /** Where it is configured, in the agent's word. */
  scope?: string | null;
  /** How it is reached, in the agent's word. */
  transport?: string | null;
  /** The names of the tools it gives the agent. */
  tools?: string[];
  /** The changes that make sense for it as it stands. */
  actions?: Exclude<McpAction, "finish_sign_in">[];
}

export type McpChange =
  | { action: "enable" | "disable" | "reconnect" | "sign_in" | "sign_out" }
  /** Ends a sign-in by the address its browser was sent to and could not open. */
  | { action: "finish_sign_in"; callbackUrl: string };

export type McpAction = McpChange["action"];

/** What fills a session's context window, as the agent last counted it. */
export interface ContextBreakdown {
  /** The model whose window it is. */
  model?: string | null;
  /** The tokens used. */
  used: number;
  /** The tokens the window holds. */
  size: number;
  parts: ContextPart[];
}

/** One part of the context window, such as the system prompt or the messages. */
export interface ContextPart {
  name: string;
  tokens: number;
  /**
   * `used` fills the window, `free` is left, `reserved` is kept from use, as
   * for compacting, and `deferred` is not in the window until it is needed.
   */
  kind: "used" | "free" | "reserved" | "deferred";
  /** What the part is made of, such as each memory file. */
  items?: ContextItem[];
}

export interface ContextItem {
  name: string;
  /** Where it comes from, such as the MCP server of a tool. */
  source?: string | null;
  tokens: number;
}

/** A run of the session's history, older than all told before it. */
export interface EarlierHistory {
  /** The session's updates, its subagents' included, in the order the agent told them. */
  updates: UpdateSessionNotification[];
  /** Whether anything older is left to tell. */
  more: boolean;
}

/**
 * What the agent does between the lines it writes, as acp-adapter tells it
 * (`_acp-adapter/session/activity`).
 */
export type Activity = ThinkingActivity | ToolInputActivity;

/** The agent thinks, whether or not it says what. */
export interface ThinkingActivity {
  type: "thinking";
  /** In ms since the epoch. */
  startedAt: number;
  /** How many tokens it has thought so far; none when not known. */
  tokens?: number;
}

/** The agent writes the input of a tool it is about to call. */
export interface ToolInputActivity {
  type: "tool_input";
  /** The agent's own name for the tool. */
  name: string;
  kind: ToolKind;
  /** The file the tool is for; none until it is known. */
  path?: string;
  /** How many lines it has written so far; none when not known. */
  lines?: number;
  /** In ms since the epoch. */
  startedAt: number;
}

/**
 * The ACP client methods the Chat answers; a host forwards them from its
 * connection. An ask comes with a signal the host aborts once the agent no
 * longer waits on it, as when the agent cancels the request
 * (`$/cancel_request`) or another client of the session answered it: the
 * Chat then closes the ask, and answers it as ACP answers a cancelled
 * request, with the `cancelled` outcome or the `cancel` action.
 */
export interface ChatClient {
  sessionUpdate(notification: UpdateSessionNotification): void;
  requestPermission(
    request: RequestPermissionRequest,
    signal?: AbortSignal,
  ): Promise<RequestPermissionResponse>;
  createElicitation(
    request: CreateElicitationRequest,
    signal?: AbortSignal,
  ): Promise<CreateElicitationResponse>;
  /** The prompts the agent side queues, in the order they will be taken, whenever they change. */
  queueChanged?(queue: QueuedPrompt[]): void;
  /**
   * What the agent does that no message or tool call tells of yet, whenever
   * it changes: each replaces the one before, and null says it is over. It is
   * no part of the session's history, and a replay does not tell it.
   */
  activityChanged?(activity: Activity | null): void;
  /** ACP's `auth/status_update`: whether, and as whom, the agent is signed in. */
  authStatus?(status: AuthStatus): void;
  /** The connection to the agent closed, with why when it is known: nothing more will come. */
  closed?(error: string | null): void;
}

/** ACP's `auth/status` and `auth/status_update`. */
export interface AuthStatus {
  state: string;
  accounts?: Array<{ label: string; description?: string | null; active?: boolean | null }> | null;
}

/** ACP's prompt capabilities, as far as the Chat reads them. */
export interface PromptCapabilities {
  image?: boolean;
}
