import type {
  ContentBlock,
  HeldPrompt,
  SessionUpdate,
  UpdateSessionNotification,
  V1,
  V1Client,
  V1Connection,
} from "@adroit-app/chat-core";
import { type Driver, FakeAgent, type Step } from "./agent.ts";

export interface FakeV1AgentOptions {
  sessionId?: string;
  pace?: "live" | "instant";
  /** Whether it speaks acp-adapter's extensions: held prompts, steering, removal. */
  extensions?: boolean;
  reply?: (text: string) => Step[];
}

interface Turn {
  prompt: ContentBlock[];
  promptId: string;
  resolve: (r: V1.PromptResponse) => void;
  reject: (error: unknown) => void;
}

/**
 * The fake agent speaking ACP v1, with or without acp-adapter's extensions,
 * as agents reached through acp-adapter do today. It plays the same steps as
 * `FakeAgent`, told in v1's terms: a prompt's request lasts its turn.
 */
export class FakeV1Agent implements V1Connection {
  readonly sessionId: string;
  readonly queue?: V1Connection["queue"];
  readonly #inner: FakeAgent;
  readonly #reply: (text: string) => Step[];
  #client: V1Client | null = null;
  #current: Turn | null = null;
  #held: Turn[] = [];
  #scripted = false;
  #serial = 0;
  readonly #seen = new Set<string>();

  constructor(options: FakeV1AgentOptions = {}) {
    this.sessionId = options.sessionId ?? "fake-session";
    this.#inner = new FakeAgent({
      sessionId: this.sessionId,
      ...(options.pace ? { pace: options.pace } : {}),
    });
    this.#reply =
      options.reply ?? ((text) => [{ type: "say", text: `You said: *${text.split("\n")[0]}*.` }]);
    if (options.extensions) {
      this.queue = {
        remove: async (promptId) => {
          const turn = this.#held.find((t) => t.promptId === promptId);
          if (!turn) return false;
          this.#held = this.#held.filter((t) => t !== turn);
          turn.resolve({ stopReason: "cancelled" });
          this.#queueChanged();
          return true;
        },
      };
    }
  }

  set driver(driver: Driver | null) {
    this.#inner.driver = driver;
  }

  connect(client: V1Client): () => void {
    this.#client = client;
    const stop = this.#inner.connect({
      sessionUpdate: (n) => this.#forward(n),
      requestPermission: (request) => {
        const subject = request.subject as
          | {
              type: string;
              command?: string;
              toolCallId?: string;
              toolCall?: { toolCallId: string };
            }
          | null
          | undefined;
        const toolCallId = subject?.toolCall?.toolCallId ?? subject?.toolCallId ?? "permission";
        return client.requestPermission({
          sessionId: request.sessionId,
          toolCall: {
            toolCallId,
            title: request.title,
            ...(subject?.command ? { rawInput: { command: subject.command } } : {}),
          },
          options: request.options as V1.PermissionOption[],
        }) as never;
      },
      createElicitation: (request) => client.createElicitation(request as never) as never,
    });
    return () => {
      stop();
      if (this.#client === client) this.#client = null;
    };
  }

  prompt(request: {
    prompt: V1.ContentBlock[];
    _meta?: Record<string, unknown>;
  }): Promise<V1.PromptResponse> {
    return new Promise((resolve, reject) => {
      const turn: Turn = {
        prompt: request.prompt as ContentBlock[],
        promptId: `held-${this.#serial++}`,
        resolve,
        reject,
      };
      if (!this.#current) {
        this.#begin(turn);
        return;
      }
      const steer = (request._meta?.acpAdapter as { steer?: boolean } | undefined)?.steer === true;
      if (steer && this.queue) {
        this.#held.unshift(turn);
        // What follows the steered prompt is its own reply, not the script it cut off.
        this.#scripted = false;
        void this.#inner.cancel();
      } else {
        this.#held.push(turn);
      }
      this.#queueChanged();
    });
  }

  async cancel(): Promise<void> {
    for (const turn of this.#held.splice(0)) turn.resolve({ stopReason: "cancelled" });
    if (this.queue) this.#queueChanged();
    await this.#inner.cancel();
  }

  /** Plays `steps`; a prompt sent while they play is answered by them. */
  async play(steps: Step[]): Promise<void> {
    this.#scripted = true;
    try {
      await this.#inner.play(steps);
    } finally {
      this.#scripted = false;
    }
  }

  #begin(turn: Turn): void {
    this.#current = turn;
    if (this.#scripted) return;
    const text = turn.prompt
      .map((b) => (b.type === "text" ? (b as { text: string }).text : ""))
      .join("");
    void this.#inner.play([{ type: "start" }, ...this.#reply(text), { type: "stop" }]);
  }

  #queueChanged(): void {
    if (!this.queue) return;
    const prompts: HeldPrompt[] = this.#held.map((t) => ({
      promptId: t.promptId,
      prompt: t.prompt as V1.ContentBlock[],
    }));
    this.#client?.queueChanged(prompts);
  }

  /** What the inner agent reports, told in v1's terms. */
  #forward({ sessionId, update }: UpdateSessionNotification): void {
    const u = update as Record<string, unknown> & { sessionUpdate: string };
    const send = (v1: Record<string, unknown>) =>
      this.#client?.sessionUpdate({ sessionId, update: v1 as V1.SessionUpdate });
    switch (u.sessionUpdate) {
      case "state_update": {
        if (sessionId !== this.sessionId || u.state !== "idle" || !this.#current) return;
        const turn = this.#current;
        this.#current = null;
        // v1 has no stop reason for a failure: the prompt's request fails instead.
        if (u.stopReason === "error") turn.reject(u.error);
        else
          turn.resolve({
            stopReason: (u.stopReason as V1.StopReason) ?? "end_turn",
            ...(u.usage ? { usage: u.usage as V1.Usage } : {}),
          });
        const next = this.#held.shift();
        if (next) {
          this.#queueChanged();
          this.#begin(next);
        }
        return;
      }
      case "user_message":
      case "agent_message":
      case "agent_thought":
        for (const content of (u.content as ContentBlock[] | null | undefined) ?? []) {
          send({ sessionUpdate: `${u.sessionUpdate}_chunk`, content });
        }
        return;
      case "user_message_chunk":
      case "agent_message_chunk":
      case "agent_thought_chunk": {
        // v1 agents rarely name their messages; the Chat tells them apart itself.
        const { messageId: _, ...chunk } = u;
        send(chunk);
        return;
      }
      case "tool_call_update": {
        const id = `${sessionId}/${u.toolCallId as string}`;
        const first = !this.#seen.has(id);
        this.#seen.add(id);
        send(first ? { ...u, sessionUpdate: "tool_call", title: u.title ?? "" } : u);
        return;
      }
      case "plan_update": {
        const plan = u.plan as { entries?: unknown };
        send({ sessionUpdate: "plan", entries: plan.entries ?? [] });
        return;
      }
      default:
        send(u as SessionUpdate as Record<string, unknown>);
    }
  }
}
