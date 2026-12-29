import {
  type ChatClient,
  type ChatConnection,
  type ContextBreakdown,
  type McpChange,
  type McpServer,
  type DeliveryOutcome,
  fromV1,
  type HeldPrompt,
  type PromptDelivery,
  type PromptResponse,
  type SessionConfigOption,
} from "@adroit-app/chat-core";
import {
  OpenAsks,
  pluginTransport,
  Reopening,
  type SessionInfo,
  type ToUi,
  type Transport,
  tauriConnection,
} from "./connection.ts";

/**
 * The session the Rust side runs, as the Chat's `ChatConnection`: spoken to
 * in ACP v2 when the agent speaks it, as acp-adapter does, and otherwise
 * through `fromV1`. `onReopen` is given the session signing in opened.
 */
export async function tauriChat(
  transport: Transport = pluginTransport(),
  options: { onReopen?: (connection: ChatConnection, info: SessionInfo) => void } = {},
): Promise<{ connection: ChatConnection; info: SessionInfo }> {
  const info = await transport.invoke<SessionInfo>("session");
  if (info.protocol !== 2) {
    const v1 = await tauriConnection(
      { invoke: transport.invoke.bind(transport), listen: transport.listen.bind(transport) },
      { onReopen: (next, opened) => options.onReopen?.(fromV1(next), opened) },
    );
    return { connection: fromV1(v1.connection), info: v1.info };
  }
  let client: ChatClient | null = null;
  let listening = false;
  /** Prompts sent and not yet taken in, in the order sent, with the id acp-adapter holds each under once it says. */
  let sent: Array<{ key: string; prompt: string; promptId?: string }> = [];
  const answer = (id: number, response: unknown) =>
    void transport.invoke("answer", { id, response });
  const asks = new OpenAsks(answer);
  const reopening = new Reopening();
  /** The session signing in opened has a Chat to give what it said to, once one connects. */
  let handOver = false;

  const receive = (message: ToUi) => {
    if (reopening.hold(message)) return;
    if (message.type === "queueChanged") {
      // A queued prompt carries no key, and the queue lists those given to
      // the agent ahead of those held, so a new id goes to the earliest sent
      // prompt without one that says the same; one that says what none was
      // sent as stays unknown, as a guess could withdraw another prompt.
      const prompts = message.prompts as HeldPrompt[];
      const known = new Set(sent.map((s) => s.promptId));
      for (const held of prompts) {
        if (known.has(held.promptId)) continue;
        const said = canonical(held.prompt);
        const submission = sent.find((s) => s.promptId === undefined && s.prompt === said);
        if (submission) submission.promptId = held.promptId;
      }
      client?.queueChanged?.(
        prompts.flatMap((held) => {
          const submission = sent.find((s) => s.promptId === held.promptId);
          return submission && held.delivery
            ? [{ idempotencyKey: submission.key, delivery: held.delivery }]
            : [];
        }),
      );
      return;
    }
    const to = client;
    if (!to) return;
    switch (message.type) {
      case "sessionUpdate":
        to.sessionUpdate(message.notification as never);
        return;
      case "requestPermission":
        void to.requestPermission(message.request as never, asks.open(message.id)).then(
          (response) => asks.settle(message.id, response),
          () => asks.settle(message.id, { outcome: { outcome: "cancelled" } }),
        );
        return;
      case "createElicitation":
        void to.createElicitation(message.request as never, asks.open(message.id)).then(
          (response) => asks.settle(message.id, response),
          () => asks.settle(message.id, { action: "cancel" }),
        );
        return;
      case "withdrawn":
        asks.withdraw(message.id);
        return;
      case "activityChanged":
        if (message.sessionId === current.sessionId) to.activityChanged?.(message.activity);
        return;
      case "authStatus":
        to.authStatus?.(message.status);
        return;
      case "closed":
        to.sessionUpdate({
          sessionId: current.sessionId,
          update: {
            sessionUpdate: "notice",
            severity: "error",
            title: "The agent has stopped",
            description: message.error,
          },
        } as never);
        to.closed?.(message.error);
        return;
    }
  };
  const giveBack = () => {
    const { messages, closed } = reopening.giveBack();
    for (const message of messages) receive(message);
    if (closed) client?.closed?.(closed.error);
  };

  const build = (opened: SessionInfo): ChatConnection => ({
    sessionId: opened.sessionId,
    abilities: {
      ...(opened.extensions
        ? { withdraw: true, ...(opened.delivery ? { delivery: opened.delivery } : {}) }
        : {}),
      ...(opened.context ? { context: true } : {}),
    },
    ...(opened.signInRequired ? { signInRequired: true } : {}),
    promptCapabilities: { image: opened.images === true },
    ...(opened.configOptions
      ? { configOptions: opened.configOptions as SessionConfigOption[] }
      : {}),
    setConfigOption: async (configId, value) =>
      (
        await transport.invoke<{ configOptions: SessionConfigOption[] }>("set_config_option", {
          configId,
          value,
        })
      ).configOptions,
    ...(opened.canSetTitle
      ? { setTitle: (title: string) => transport.invoke<void>("set_title", { title }) }
      : {}),
    ...(opened.contextBreakdown
      ? { readContext: () => transport.invoke<ContextBreakdown>("read_context") }
      : {}),
    ...(opened.mcp
      ? {
          mcp: {
            list: async () =>
              (await transport.invoke<{ servers: McpServer[] }>("mcp_servers")).servers,
            change: (server: string, change: McpChange) =>
              transport.invoke<{ signInUrl?: string }>("change_mcp_server", { server, change }),
          },
        }
      : {}),
    auth: {
      methods: opened.authMethods ?? [],
      async authenticate(methodId, meta) {
        reopening.begin(current.sessionId);
        let next: SessionInfo;
        try {
          next = await transport.invoke<SessionInfo>("authenticate", {
            methodId,
            ...(meta ? { meta } : {}),
          });
        } catch (error) {
          giveBack();
          throw error;
        }
        if (next.sessionId === current.sessionId) {
          giveBack();
          return;
        }
        current = next;
        handOver = options.onReopen !== undefined;
        options.onReopen?.(build(next), next);
        if (!handOver) reopening.release();
      },
    },
    async prompt({ prompt, idempotencyKey, delivery, context }) {
      const submission: (typeof sent)[number] = {
        key: idempotencyKey,
        prompt: canonical(prompt),
      };
      sent.push(submission);
      try {
        return await transport.invoke<PromptResponse>("prompt", {
          prompt,
          idempotencyKey,
          meta: adapterMeta({
            ...(delivery && opened.extensions ? { delivery } : {}),
            ...(context?.length && opened.context ? { context } : {}),
          }),
        });
      } finally {
        sent = sent.filter((s) => s !== submission);
      }
    },
    cancel: () => transport.invoke<void>("cancel"),
    ...(opened.extensions
      ? {
          async withdraw(key: string) {
            const promptId = sent.find((s) => s.key === key)?.promptId;
            if (!promptId) return false;
            return transport.invoke<boolean>("queue_remove", { promptId });
          },
          async deliver(key: string, delivery: PromptDelivery) {
            const promptId = sent.find((s) => s.key === key)?.promptId;
            if (!promptId) return "absent";
            return transport.invoke<DeliveryOutcome>("queue_deliver", { promptId, delivery });
          },
        }
      : {}),
    connect(next) {
      client = next;
      if (!listening) {
        listening = true;
        void transport.listen(receive);
      }
      if (handOver && opened.sessionId === current.sessionId) {
        handOver = false;
        for (const message of reopening.release()) receive(message);
      }
      return () => {
        if (client === next) client = null;
      };
    },
  });

  let current = info;
  return { connection: build(info), info };
}

/** acp-adapter's part of a prompt's `_meta`, or none when it says nothing. */
function adapterMeta(
  ours: Record<string, unknown>,
): { acpAdapter: Record<string, unknown> } | null {
  return Object.keys(ours).length > 0 ? { acpAdapter: ours } : null;
}

/** `value` as JSON with its keys sorted and its empty fields left out, so two writings of one prompt compare equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, field]) => field !== null && field !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );
}
