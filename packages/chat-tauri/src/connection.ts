import type { HeldPrompt, V1, V1Client, V1Connection } from "@adroit-app/chat-core";
import { Channel, invoke } from "@tauri-apps/api/core";

/** The session the Rust side opened, as its `session` command gives it. */
export interface SessionInfo {
  sessionId: string;
  cwd: string;
  /** The agent's name and title, as it introduced itself. */
  agent: { name?: string; title?: string | null } | null;
  /** The agent side is acp-adapter's, with its held-prompt extensions. */
  extensions: boolean;
  /** What the host passes on to the page, such as the user's settings. */
  settings?: Record<string, unknown> | null;
  /** How the host names the agent, for the window's title. */
  label?: string;
}

/** A message from the Rust side, as `adroit_chat::bridge::ToUi` writes it. */
export type ToUi =
  | { type: "sessionUpdate"; notification: V1.SessionNotification }
  | { type: "requestPermission"; id: number; request: V1.RequestPermissionRequest }
  | { type: "createElicitation"; id: number; request: V1.CreateElicitationRequest }
  | { type: "queueChanged"; sessionId: string; prompts: HeldPrompt[] }
  | { type: "closed"; error: string | null };

/** How the page reaches the Rust side: its commands, and the messages it sends. */
export interface Transport {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  /** Starts the messages, the held ones first. */
  listen(onMessage: (message: ToUi) => void): Promise<void>;
}

/** The `adroit-chat` Tauri plugin's commands and channel. */
export function pluginTransport(): Transport {
  return {
    invoke: (command, args) => invoke(`plugin:adroit-chat|${command}`, args),
    async listen(onMessage) {
      const channel = new Channel<ToUi>();
      channel.onmessage = onMessage;
      await invoke("plugin:adroit-chat|connect", { onMessage: channel });
    },
  };
}

/**
 * The session the Rust side runs, as an ACP v1 connection for `fromV1`.
 * Messages that come while no client is connected are dropped; the Rust side
 * holds them until the page listens, which happens on the first `connect`.
 */
export async function tauriConnection(
  transport: Transport = pluginTransport(),
): Promise<{ connection: V1Connection; info: SessionInfo }> {
  const info = await transport.invoke<SessionInfo>("session");
  let client: V1Client | null = null;
  let listening = false;
  const answer = (id: number, response: unknown) =>
    void transport.invoke("answer", { id, response });

  const receive = (message: ToUi) => {
    const to = client;
    if (!to) return;
    switch (message.type) {
      case "sessionUpdate":
        to.sessionUpdate(message.notification);
        return;
      case "requestPermission":
        void to.requestPermission(message.request).then(
          (response) => answer(message.id, response),
          () => answer(message.id, { outcome: { outcome: "cancelled" } }),
        );
        return;
      case "createElicitation":
        void to.createElicitation(message.request).then(
          (response) => answer(message.id, response),
          () => answer(message.id, { action: "cancel" }),
        );
        return;
      case "queueChanged":
        to.queueChanged(message.prompts);
        return;
      case "closed":
        to.sessionUpdate({
          sessionId: info.sessionId,
          update: {
            sessionUpdate: "notice",
            severity: "error",
            title: "The agent has stopped",
            description: message.error,
          },
        } as unknown as V1.SessionNotification);
        return;
    }
  };

  const connection: V1Connection = {
    sessionId: info.sessionId,
    prompt: ({ prompt, _meta }) =>
      transport.invoke<V1.PromptResponse>("prompt", { prompt, meta: _meta ?? null }),
    cancel: () => transport.invoke<void>("cancel"),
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
    ...(info.extensions
      ? {
          queue: {
            remove: (promptId: string) => transport.invoke<boolean>("queue_remove", { promptId }),
          },
        }
      : {}),
  };
  return { connection, info };
}
