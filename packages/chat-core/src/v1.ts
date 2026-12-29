import type {
  ContentBlock,
  PromptResponse,
  SessionConfigOption,
  SessionUpdate,
  ToolCallContent,
  ToolCallUpdate,
  V1,
} from "./acp.ts";
import type {
  Activity,
  AuthHandle,
  AuthStatus,
  ChatClient,
  ChatConnection,
  Delivering,
  DeliveryOutcome,
  PromptCapabilities,
  PromptDelivery,
} from "./connection.ts";
import { unifiedDiff } from "./diff.ts";
import { progressIn } from "./progress.ts";

/** A queued prompt as acp-adapter lists it. */
export interface HeldPrompt {
  promptId: string;
  prompt: V1.ContentBlock[];
  /** How it reaches the agent, as the agent honours it. */
  delivery?: PromptDelivery;
}

/** One ACP v1 session, as a host reaches it. */
export interface V1Connection {
  readonly sessionId: string;
  /** `session/prompt`; resolves when the prompt's turn ends. */
  prompt(request: {
    prompt: V1.ContentBlock[];
    _meta?: Record<string, unknown>;
  }): Promise<V1.PromptResponse>;
  /** `session/cancel`. */
  cancel(): Promise<void>;
  /** Routes the agent's calls on this session and its subagents' to `client`. */
  connect(client: V1Client): () => void;
  /**
   * acp-adapter's queue, when the agent side offers it: prompts sent during
   * a turn are queued there, and can be removed or delivered another way.
   */
  queue?: {
    remove(promptId: string): Promise<boolean>;
    deliver?(promptId: string, delivery: PromptDelivery): Promise<DeliveryOutcome>;
  };
  /**
   * What acp-adapter delivers a prompt sent during a turn as, as its
   * `initialize` said in `_meta.acpAdapter.delivery`.
   */
  readonly delivery?: Delivering;
  /**
   * The agent is given a prompt's context, as acp-adapter's `initialize`
   * said in `_meta.acpAdapter.context`: each prompt's goes in its `_meta`.
   */
  readonly context?: boolean;
  /** The session could not open until the user signs in. */
  readonly signInRequired?: boolean;
  /** ACP v1's `promptCapabilities`: what a prompt may carry besides text. */
  readonly promptCapabilities?: PromptCapabilities;
  /** The session's config options, as the response that opened it gave them. */
  readonly configOptions?: V1.SessionConfigOption[] | null;
  /** The session's modes, as the response that opened it gave them: v1's settings before config options. */
  readonly modes?: V1.SessionModeState | null;
  /** `session/set_config_option`: resolves with every option as the agent then has them. */
  setConfigOption?(configId: string, value: string | boolean): Promise<V1.SessionConfigOption[]>;
  /** ACP's `authMethods` and `authenticate`, when the agent asks for sign-in. */
  readonly auth?: AuthHandle;
}

/** The v1 client methods the Chat answers, with acp-adapter's queue notification. */
export interface V1Client {
  sessionUpdate(notification: V1.SessionNotification): void;
  requestPermission(
    request: V1.RequestPermissionRequest,
    signal?: AbortSignal,
  ): Promise<V1.RequestPermissionResponse>;
  createElicitation(
    request: V1.CreateElicitationRequest,
    signal?: AbortSignal,
  ): Promise<V1.CreateElicitationResponse>;
  /** `_acp-adapter/queue/changed`: the prompts the session holds, in order. */
  queueChanged(prompts: HeldPrompt[]): void;
  /** `_acp-adapter/session/activity`: what the agent does that no update tells of yet. */
  activityChanged?(activity: Activity | null): void;
  /** ACP's `auth/status_update`. */
  authStatus?(status: AuthStatus): void;
  /** The connection to the agent closed, with why when it is known. */
  closed?(error: string | null): void;
}

interface Submission {
  prompt: ContentBlock[];
  key: string;
  /** How it is to reach the agent if a turn runs, as the Chat asked. */
  delivery?: PromptDelivery;
  /** What goes with it that is not the user's message. */
  context?: readonly string[];
  resolve: (r: PromptResponse) => void;
  reject: (e: unknown) => void;
  /** Sent to the agent; with acp-adapter's queue, as soon as it is written. */
  sent: boolean;
  /** The id acp-adapter queues it under, and how it last listed it as delivered. */
  promptId?: string;
  listed?: PromptDelivery;
  /** Being withdrawn: gone from the queue, it was not taken in, unless the withdrawal is refused. */
  withdrawing?: boolean;
  /**
   * What its leaving the queue while its withdrawal was pending made of it,
   * judged then and settled if the withdrawal is refused.
   */
  left?: Leaving;
  /** Taken into another prompt's turn, which its response ends with. */
  joined?: boolean;
}

/** What a prompt that leaves acp-adapter's queue became. */
type Leaving = "dropped" | "joined" | "first";

const CANCELLED = { code: -32800, message: "Request cancelled" };
/** Why a prompt fails once the connection to the agent has closed. */
const GONE = { code: -32603, message: "The agent has stopped" };

/**
 * `connection` seen as an ACP v2 session, so the Chat keeps one model of a
 * session whichever protocol the agent speaks. v1 tells foreground work by a
 * prompt's request lasting the turn; this tells it as v2 does, by state
 * updates, and gives messages the ids v1 leaves out.
 *
 * With acp-adapter's queue, prompts sent during a turn go to the agent at
 * once, delivered as they ask, and are queued there. One taken into the turn
 * running leaves the queue and is shown in that turn; any other runs as its
 * own turn, in the order the queue lists. A plain v1 agent takes one prompt
 * at a time, so they wait here until the turn ends.
 */
export function fromV1(connection: V1Connection): ChatConnection {
  const queued = connection.queue !== undefined;
  const queue = connection.queue;
  let client: ChatClient | null = null;
  let running: Submission | null = null;
  /** The connection closed: no turn starts again. */
  let closed = false;
  /** The turn is being cancelled: the prompts that leave the queue are dropped, not taken in. */
  let cancelling = false;
  let held: Submission[] = [];
  let serial = 0;
  const ids = new MessageIds(() => `v1-${serial++}`);
  const emit = (update: Record<string, unknown>, sessionId = connection.sessionId) =>
    client?.sessionUpdate({ sessionId, update: update as SessionUpdate });
  // An agent that sends config options has them stand for its modes, as v2 has only them.
  const configured = (connection.configOptions?.length ?? 0) > 0;
  let modes = configured ? null : (connection.modes ?? null);
  const initialOptions = configured
    ? (connection.configOptions ?? []).map(optionFromV1)
    : modes
      ? [modesOption(modes)]
      : null;

  const start = (submission: Submission) => {
    running = submission;
    ids.interrupt(connection.sessionId);
    const messageId = `user-${serial++}`;
    emit({ sessionUpdate: "state_update", state: "running" });
    emit({ sessionUpdate: "user_message", messageId, content: submission.prompt });
    submission.resolve({ messageId });
    if (!submission.sent) send(submission);
  };

  const finish = (stop: Record<string, unknown>) => {
    running = null;
    cancelling = false;
    emit({ sessionUpdate: "state_update", state: "idle", ...stop });
    if (closed) return;
    // One taken into the turn, or dropped with it, while its withdrawal is pending is no turn of its own.
    const next = held.find((h) => h.left !== "joined" && h.left !== "dropped");
    if (!next) return;
    held = held.filter((h) => h !== next);
    start(next);
  };

  const send = (submission: Submission) => {
    submission.sent = true;
    const meta: Record<string, unknown> = { idempotencyKey: submission.key };
    const ours: Record<string, unknown> = {};
    if (submission.delivery && queued) ours.delivery = submission.delivery;
    if (submission.context?.length && connection.context) ours.context = submission.context;
    if (Object.keys(ours).length > 0) meta.acpAdapter = ours;
    connection.prompt({ prompt: submission.prompt as V1.ContentBlock[], _meta: meta }).then(
      (response) => {
        if (submission.joined) return;
        // Taken into the turn while its withdrawal was pending: answered with that turn. Answered
        // cancelled, it is the one withdrawn, which the queue drops the same way.
        if (submission.left === "joined" && response.stopReason !== "cancelled") {
          delete submission.left;
          join(submission);
          return;
        }
        if (running === submission) {
          const thought = thinkingTokensOf(response);
          finish({
            stopReason: response.stopReason,
            ...(response.usage ? { usage: response.usage } : {}),
            ...(thought !== null ? { _meta: { acpAdapter: { thinkingTokens: thought } } } : {}),
          });
        } else {
          // Dropped before its turn began: withdrawn, or cancelled with the turn.
          held = held.filter((h) => h !== submission);
          submission.reject(CANCELLED);
        }
      },
      (error: unknown) => {
        if (submission.joined) return;
        if (running === submission) {
          finish({ stopReason: "error", error: errorOf(error) });
        } else {
          held = held.filter((h) => h !== submission);
          submission.reject(error);
        }
      },
    );
  };

  /** A prompt the agent took into the turn running: shown there, its request answered. */
  const join = (submission: Submission) => {
    submission.joined = true;
    held = held.filter((h) => h !== submission);
    ids.interrupt(connection.sessionId);
    const messageId = `user-${serial++}`;
    emit({ sessionUpdate: "user_message", messageId, content: submission.prompt });
    submission.resolve({ messageId });
  };

  /**
   * What a prompt that left the queue became: dropped while the turn is
   * cancelled, taken into the turn running when it went next, otherwise the
   * next turn.
   */
  const leaving = (submission: Submission): Leaving =>
    cancelling ? "dropped" : running && submission.listed === "next" ? "joined" : "first";

  const leave = (submission: Submission, as: Leaving) => {
    if (as === "dropped") held = held.filter((h) => h !== submission);
    else if (as === "joined") join(submission);
    else if (running || closed) held = [submission, ...held.filter((h) => h !== submission)];
    else {
      held = held.filter((h) => h !== submission);
      start(submission);
    }
  };

  /**
   * Follows acp-adapter's queue: a new id goes to the earliest prompt sent
   * without one, as the queue lists each prompt once it is sent. A prompt
   * sent next that leaves it while the turn runs was taken into that turn;
   * any other that leaves it runs next, so it goes first, unless the turn
   * is being cancelled, which drops them all.
   */
  const followQueue = (prompts: HeldPrompt[]) => {
    const known = new Set(held.map((h) => h.promptId));
    for (const p of prompts) {
      if (known.has(p.promptId)) continue;
      const submission = held.find((h) => h.sent && h.promptId === undefined);
      if (submission) submission.promptId = p.promptId;
    }
    const listed = new Map(prompts.map((p, i) => [p.promptId, { at: i, delivery: p.delivery }]));
    const gone: Submission[] = [];
    for (const h of held) {
      const at = h.promptId === undefined ? undefined : listed.get(h.promptId);
      if (at) {
        if (at.delivery) h.listed = at.delivery;
      } else if (h.promptId !== undefined) {
        if (h.withdrawing) h.left ??= leaving(h);
        else gone.push(h);
      }
    }
    for (const h of gone) leave(h, leaving(h));
    const place = (h: Submission) =>
      h.promptId === undefined
        ? prompts.length
        : (listed.get(h.promptId)?.at ?? (h.withdrawing ? prompts.length : -1));
    held = [...held].sort((a, b) => place(a) - place(b));
    client?.queueChanged?.(
      held.flatMap((h) =>
        h.promptId !== undefined && h.listed && listed.has(h.promptId)
          ? [{ idempotencyKey: h.key, delivery: h.listed }]
          : [],
      ),
    );
  };

  return {
    sessionId: connection.sessionId,
    abilities: {
      withdraw: true,
      ...(connection.delivery && queue?.deliver ? { delivery: connection.delivery } : {}),
      ...(connection.context ? { context: true } : {}),
    },
    ...(connection.signInRequired ? { signInRequired: true } : {}),
    ...(connection.promptCapabilities ? { promptCapabilities: connection.promptCapabilities } : {}),
    ...(connection.auth ? { auth: connection.auth } : {}),
    ...(initialOptions ? { configOptions: initialOptions } : {}),
    ...(connection.setConfigOption && !modes
      ? {
          setConfigOption: async (configId: string, value: string | boolean) =>
            ((await connection.setConfigOption?.(configId, value)) ?? []).map(optionFromV1),
        }
      : {}),
    prompt({ prompt, idempotencyKey, delivery, context }) {
      return new Promise((resolve, reject) => {
        if (closed) {
          reject(GONE);
          return;
        }
        const submission: Submission = {
          prompt,
          key: idempotencyKey,
          ...(delivery ? { delivery } : {}),
          ...(context?.length ? { context } : {}),
          resolve,
          reject,
          sent: false,
        };
        if (!running) {
          start(submission);
          return;
        }
        held.push(submission);
        if (queued) send(submission);
      });
    },
    async cancel() {
      if (!queued) {
        for (const h of held.splice(0)) h.reject(CANCELLED);
      } else if (running) {
        cancelling = true;
      }
      await connection.cancel();
    },
    async withdraw(key) {
      const submission = held.find((h) => h.key === key);
      if (!submission) return false;
      if (!queue) {
        held = held.filter((h) => h !== submission);
        submission.reject(CANCELLED);
        return true;
      }
      if (!submission.promptId) return false;
      submission.withdrawing = true;
      const refused = () => {
        submission.withdrawing = false;
        const left = submission.left;
        delete submission.left;
        if (left && held.includes(submission)) leave(submission, left);
      };
      const removed = await queue.remove(submission.promptId).catch((error: unknown) => {
        refused();
        throw error;
      });
      if (removed) {
        delete submission.left;
        held = held.filter((h) => h !== submission);
      } else refused();
      return removed;
    },
    ...(queue?.deliver
      ? {
          async deliver(key: string, delivery: PromptDelivery): Promise<DeliveryOutcome> {
            const submission = held.find((h) => h.key === key);
            if (!submission) return "absent";
            if (!submission.promptId) return "kept";
            return (await queue.deliver?.(submission.promptId, delivery)) ?? "kept";
          },
        }
      : {}),
    connect(next) {
      client = next;
      const stop = connection.connect({
        sessionUpdate(notification) {
          const u = notification.update as { sessionUpdate: string; currentModeId?: string };
          if (u.sessionUpdate === "current_mode_update") {
            if (!modes || notification.sessionId !== connection.sessionId) return;
            modes = { ...modes, currentModeId: u.currentModeId ?? modes.currentModeId };
            emit({ sessionUpdate: "config_option_update", configOptions: [modesOption(modes)] });
            return;
          }
          const update = updateFromV1(notification.update, notification.sessionId, ids);
          if (update) emit(update, notification.sessionId);
        },
        requestPermission(request, signal) {
          const toolCall = toolCallFromV1(request.toolCall);
          return next.requestPermission(
            {
              sessionId: request.sessionId,
              title: request.toolCall.title ?? "Permission",
              subject: { type: "tool_call", toolCall },
              options: request.options,
            },
            signal,
          ) as Promise<V1.RequestPermissionResponse>;
        },
        createElicitation(request, signal) {
          return next.createElicitation(
            request as never,
            signal,
          ) as Promise<V1.CreateElicitationResponse>;
        },
        activityChanged(activity) {
          next.activityChanged?.(activity);
        },
        authStatus(status) {
          next.authStatus?.(status);
        },
        closed(error) {
          closed = true;
          running = null;
          for (const h of held.splice(0)) h.reject(GONE);
          next.closed?.(error);
        },
        queueChanged(prompts) {
          followQueue(prompts);
        },
      });
      return () => {
        stop();
        if (client === next) client = null;
      };
    },
  };
}

/** The ids of the messages a v1 agent streams without ids, per session. */
class MessageIds {
  readonly #next: () => string;
  readonly #current = new Map<string, { kind: string; id: string }>();
  /** The calls that told progress, each with its session. */
  readonly #progress = new Set<string>();

  constructor(next: () => string) {
    this.#next = next;
  }

  /** The id of a chunk of `kind`: the message being streamed, or a new one. */
  of(sessionId: string, kind: string): string {
    const current = this.#current.get(sessionId);
    if (current?.kind === kind) return current.id;
    const id = this.#next();
    this.#current.set(sessionId, { kind, id });
    return id;
  }

  /**
   * Something other than a chunk came: the next chunk starts a new message.
   * Told beside the agent's work, progress can come in the middle of a
   * message, which goes on.
   */
  interrupt(sessionId: string, update: Record<string, unknown> = {}): void {
    const call = `${sessionId}/${update.toolCallId}`;
    if (progressIn(update) !== null) this.#progress.add(call);
    if (!this.#progress.has(call)) this.#current.delete(sessionId);
  }
}

/** A v1 update in v2's terms; none for what v2 has no place for. */
function updateFromV1(
  update: V1.SessionUpdate,
  sessionId: string,
  ids: MessageIds,
): Record<string, unknown> | null {
  const u = update as Record<string, unknown> & { sessionUpdate: string };
  switch (u.sessionUpdate) {
    case "user_message_chunk":
    case "agent_message_chunk":
    case "agent_thought_chunk": {
      const messageId = (u.messageId as string | undefined) ?? ids.of(sessionId, u.sessionUpdate);
      return { ...u, messageId };
    }
    default:
      ids.interrupt(sessionId, u);
  }
  switch (u.sessionUpdate) {
    case "tool_call":
    case "tool_call_update":
      return {
        ...toolCallFromV1(u as unknown as V1.ToolCallUpdate),
        sessionUpdate: "tool_call_update",
      };
    case "plan":
      return {
        sessionUpdate: "plan_update",
        plan: { type: "items", planId: "plan", entries: u.entries },
      };
    case "available_commands_update":
      return {
        sessionUpdate: "available_commands_update",
        availableCommands: (u.availableCommands as V1.AvailableCommand[]).map((c) => ({
          type: "command",
          ...c,
        })),
      };
    case "current_mode_update":
      return null;
    case "config_option_update":
      return {
        sessionUpdate: "config_option_update",
        configOptions: (u.configOptions as V1.SessionConfigOption[]).map(optionFromV1),
      };
    default:
      return u;
  }
}

/** A v1 config option as v2 names it: its `id` is v2's `configId`. */
function optionFromV1(option: V1.SessionConfigOption): SessionConfigOption {
  const { id, ...rest } = option;
  return { ...rest, configId: id } as SessionConfigOption;
}

/** v1's modes as the mode setting v2 reports in config options. */
function modesOption(modes: V1.SessionModeState): SessionConfigOption {
  return {
    type: "select",
    configId: "mode",
    name: "Mode",
    category: "mode",
    currentValue: modes.currentModeId,
    options: modes.availableModes.map((m) => ({
      value: m.id,
      name: m.name,
      ...(m.description ? { description: m.description } : {}),
    })),
  };
}

function toolCallFromV1(call: V1.ToolCallUpdate): ToolCallUpdate {
  const { content, ...rest } = call;
  return {
    ...(rest as ToolCallUpdate),
    ...(content != null ? { content: content.map(contentFromV1) } : {}),
  };
}

function contentFromV1(content: V1.ToolCallContent): ToolCallContent {
  if (content.type !== "diff") return content as ToolCallContent;
  const diff = content as V1.Diff & { type: "diff" };
  return {
    type: "diff",
    changes: [{ operation: diff.oldText == null ? "add" : "modify", path: diff.path }],
    patch: { format: "git_patch", text: unifiedDiff(diff.oldText, diff.newText) },
  } as ToolCallContent;
}

/** `error` as v2 reports a turn's, its data kept: often the only place the reason is. */
function errorOf(error: unknown): { code: number; message: string; data?: unknown } {
  if (error && typeof error === "object" && "message" in error) {
    const e = error as { code?: number; message: unknown; data?: unknown };
    return {
      code: typeof e.code === "number" ? e.code : -32603,
      message: String(e.message),
      ...(e.data !== undefined && e.data !== null ? { data: e.data } : {}),
    };
  }
  return { code: -32603, message: String(error) };
}

/**
 * The tokens acp-adapter says the turn thought without saying what, in
 * `_meta.acpAdapter.thinkingTokens` of the response or of its usage.
 */
function thinkingTokensOf(response: V1.PromptResponse): number | null {
  const from = (meta: unknown) =>
    (meta as { acpAdapter?: { thinkingTokens?: unknown } } | null | undefined)?.acpAdapter
      ?.thinkingTokens;
  const tokens =
    from((response as { _meta?: unknown })._meta) ??
    from((response.usage as { _meta?: unknown } | null | undefined)?._meta);
  return typeof tokens === "number" ? tokens : null;
}
