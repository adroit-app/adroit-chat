import {
  type ChatClient,
  type ChatConnection,
  fromV1,
  type HeldPrompt,
  type PromptResponse,
  type SessionConfigOption,
} from "@adroit-app/chat-core";
import {
  pluginTransport,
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
  /** Prompts sent and not yet taken in, in the order sent, which acp-adapter holds in the same order. */
  let sent: Array<{ key: string; promptId?: string }> = [];
  const answer = (id: number, response: unknown) =>
    void transport.invoke("answer", { id, response });

  const receive = (message: ToUi) => {
    if (message.type === "queueChanged") {
      const prompts = message.prompts as HeldPrompt[];
      // The first held prompt is the earliest sent still waiting.
      const waiting = sent.slice(sent.length - prompts.length);
      prompts.forEach((p, i) => {
        const submission = waiting[i];
        if (submission) submission.promptId = p.promptId;
      });
      return;
    }
    const to = client;
    if (!to) return;
    switch (message.type) {
      case "sessionUpdate":
        to.sessionUpdate(message.notification as never);
        return;
      case "requestPermission":
        void to.requestPermission(message.request as never).then(
          (response) => answer(message.id, response),
          () => answer(message.id, { outcome: { outcome: "cancelled" } }),
        );
        return;
      case "createElicitation":
        void to.createElicitation(message.request as never).then(
          (response) => answer(message.id, response),
          () => answer(message.id, { action: "cancel" }),
        );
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
        return;
    }
  };

  const build = (opened: SessionInfo): ChatConnection => ({
    sessionId: opened.sessionId,
    abilities: { steer: true, withdraw: true },
    ...(opened.signInRequired ? { signInRequired: true } : {}),
    promptCapabilities: { image: opened.images === true },
    ...(opened.configOptions
      ? { configOptions: opened.configOptions as SessionConfigOption[] }
      : {}),
    ...(opened.canSetTitle
      ? { setTitle: (title: string) => transport.invoke<void>("set_title", { title }) }
      : {}),
    auth: {
      methods: opened.authMethods ?? [],
      async authenticate(methodId) {
        const next = await transport.invoke<SessionInfo>("authenticate", { methodId });
        if (next.sessionId === current.sessionId) return;
        current = next;
        options.onReopen?.(build(next), next);
      },
    },
    async prompt({ prompt, idempotencyKey, steer }) {
      const submission = { key: idempotencyKey };
      sent.push(submission);
      try {
        return await transport.invoke<PromptResponse>("prompt", {
          prompt,
          idempotencyKey,
          meta: steer ? { acpAdapter: { steer: true } } : null,
        });
      } finally {
        sent = sent.filter((s) => s !== submission);
      }
    },
    cancel: () => transport.invoke<void>("cancel"),
    async withdraw(key) {
      const promptId = sent.find((s) => s.key === key)?.promptId;
      if (!promptId) return false;
      return transport.invoke<boolean>("queue_remove", { promptId });
    },
    connect(next) {
      client = next;
      if (!listening) {
        listening = true;
        void transport.listen(receive);
      }
      return () => {
        if (client === next) client = null;
      };
    },
  });

  let current = info;
  return { connection: build(info), info };
}
