import type {
  CompletionItem,
  CompletionProvider,
  AuthStatus,
  FileFinder,
  HeldPrompt,
  OpenImage,
  SignInMethod,
  V1,
  V1Client,
  V1Connection,
} from "@adroit-app/chat-core";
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
  /** How the host names the agent, for the window's title and its header. */
  label?: string;
  /** The model and mode the host started the agent with, when it chose them. */
  model?: string | null;
  mode?: string | null;
  /** The session's config options, as the response that opened it gave them. */
  configOptions?: unknown[] | null;
  /** The session's modes (ACP v1), as the response that opened it gave them. */
  modes?: unknown;
  /** The session could not open until the user signs in; `sessionId` is empty until then. */
  signInRequired?: boolean;
  /** Prompts may carry images, as the agent said in its prompt capabilities. */
  images?: boolean;
  /** The session can be renamed, as the agent said. */
  canSetTitle?: boolean;
  /** The ways to sign in the agent offers (ACP's `authMethods`). */
  authMethods?: SignInMethod[];
  /** The ACP version the agent speaks to the Chat: 2, or 1 for an agent that speaks only v1. */
  protocol?: number;
  /** What acp-adapter says of the ACP it speaks: its protocols, v2 revision and SDK. */
  acp?: { protocols?: number[]; v2Revision?: string; sdk?: string } | null;
}

/** A message from the Rust side, as `adroit_chat::bridge::ToUi` writes it. */
export type ToUi =
  | { type: "sessionUpdate"; notification: V1.SessionNotification }
  | { type: "requestPermission"; id: number; request: V1.RequestPermissionRequest }
  | { type: "createElicitation"; id: number; request: V1.CreateElicitationRequest }
  | { type: "withdrawn"; id: number }
  | { type: "queueChanged"; sessionId: string; prompts: HeldPrompt[] }
  | { type: "authStatus"; status: AuthStatus }
  | { type: "closed"; error: string | null };

/** The session a message is about; none for one about the connection. */
function sessionOf(message: ToUi): string | undefined {
  switch (message.type) {
    case "sessionUpdate":
      return message.notification.sessionId;
    case "requestPermission":
    case "createElicitation":
      return (message.request as { sessionId?: string }).sessionId;
    case "queueChanged":
      return message.sessionId;
    case "withdrawn":
    case "authStatus":
    case "closed":
      return undefined;
  }
}

/**
 * Signing in may open a session, which can speak before the sign-in ends
 * and before its own Chat connects to hear it. What it says meanwhile is
 * held, and given to that Chat when it connects. What the connection says
 * of itself, such as that it closed, is for both Chats: it goes on to the
 * Chat connected now and is also kept, in order, for the opening one.
 */
export class Reopening {
  #held: { old: string; messages: Array<{ message: ToUi; given: boolean }> } | null = null;

  /** Starts holding what any session but `old`, the one signing in from, says. */
  begin(old: string): void {
    this.#held = { old, messages: [] };
  }

  /** Keeps `message` for the opening session: true when it is not to be given now. */
  hold(message: ToUi): boolean {
    if (!this.#held) return false;
    const id = sessionOf(message);
    if (id === this.#held.old) return false;
    this.#held.messages.push({ message, given: id === undefined });
    return id !== undefined;
  }

  /** Stops holding; all that was kept, in the order it came, for the opening session's Chat. */
  release(): ToUi[] {
    const messages = this.#held?.messages ?? [];
    this.#held = null;
    return messages.map((m) => m.message);
  }

  /**
   * Stops holding; what the Chat connected now was not given, in the order
   * it came, and the connection's end it was already told of, to be told
   * again after them: they came before the end, and would otherwise leave
   * the Chat looking open.
   */
  giveBack(): { messages: ToUi[]; closed: { error: string | null } | null } {
    const held = this.#held?.messages ?? [];
    this.#held = null;
    const messages = held.filter((m) => !m.given).map((m) => m.message);
    const end = held.find((m) => m.message.type === "closed")?.message;
    const closed = end?.type === "closed" && messages.length > 0 ? { error: end.error } : null;
    return { messages, closed };
  }
}

/**
 * The asks open in the Chat, each with the signal the Chat is given with
 * it, aborted once the agent withdraws the ask.
 */
export class OpenAsks {
  #open = new Map<number, AbortController>();
  #answer: (id: number, response: unknown) => void;

  constructor(answer: (id: number, response: unknown) => void) {
    this.#answer = answer;
  }

  /** Opens ask `id`: the signal to pass with it. */
  open(id: number): AbortSignal {
    const controller = new AbortController();
    this.#open.set(id, controller);
    return controller.signal;
  }

  /** Answers ask `id` with the Chat's `response`. */
  settle(id: number, response: unknown): void {
    this.#open.delete(id);
    this.#answer(id, response);
  }

  /** Closes ask `id` the agent withdrew; an ask already answered is left alone. */
  withdraw(id: number): void {
    this.#open.get(id)?.abort();
    this.#open.delete(id);
  }
}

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
  options: {
    /** A session opened by signing in, with its own connection for the page to show. */
    onReopen?: (connection: V1Connection, info: SessionInfo) => void;
  } = {},
): Promise<{ connection: V1Connection; info: SessionInfo }> {
  let info = await transport.invoke<SessionInfo>("session");
  let client: V1Client | null = null;
  let listening = false;
  const answer = (id: number, response: unknown) =>
    void transport.invoke("answer", { id, response });
  const asks = new OpenAsks(answer);
  const reopening = new Reopening();
  /** The session signing in opened has a Chat to give what it said to, once one connects. */
  let handOver = false;

  const receive = (message: ToUi) => {
    if (reopening.hold(message)) return;
    const to = client;
    if (!to) return;
    switch (message.type) {
      case "sessionUpdate":
        to.sessionUpdate(message.notification);
        return;
      case "requestPermission":
        void to.requestPermission(message.request, asks.open(message.id)).then(
          (response) => asks.settle(message.id, response),
          () => asks.settle(message.id, { outcome: { outcome: "cancelled" } }),
        );
        return;
      case "createElicitation":
        void to.createElicitation(message.request, asks.open(message.id)).then(
          (response) => asks.settle(message.id, response),
          () => asks.settle(message.id, { action: "cancel" }),
        );
        return;
      case "withdrawn":
        asks.withdraw(message.id);
        return;
      case "queueChanged":
        to.queueChanged(message.prompts);
        return;
      case "authStatus":
        to.authStatus?.(message.status);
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
        to.closed?.(message.error);
        return;
    }
  };
  const giveBack = () => {
    const { messages, closed } = reopening.giveBack();
    for (const message of messages) receive(message);
    if (closed) client?.closed?.(closed.error);
  };

  const build = (opened: SessionInfo): V1Connection => ({
    sessionId: opened.sessionId,
    ...(opened.signInRequired ? { signInRequired: true } : {}),
    promptCapabilities: { image: opened.images === true },
    ...(opened.configOptions
      ? { configOptions: opened.configOptions as V1.SessionConfigOption[] }
      : {}),
    ...(opened.modes ? { modes: opened.modes as V1.SessionModeState } : {}),
    setConfigOption: async (configId, value) =>
      (
        await transport.invoke<{ configOptions: V1.SessionConfigOption[] }>("set_config_option", {
          configId,
          value,
        })
      ).configOptions,
    auth: {
      methods: opened.authMethods ?? [],
      async authenticate(methodId, meta) {
        reopening.begin(info.sessionId);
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
        if (next.sessionId === info.sessionId) {
          giveBack();
          return;
        }
        info = next;
        handOver = options.onReopen !== undefined;
        options.onReopen?.(build(next), next);
        if (!handOver) reopening.release();
      },
    },
    prompt: ({ prompt, _meta }) =>
      transport.invoke<V1.PromptResponse>("prompt", { prompt, meta: _meta ?? null }),
    cancel: () => transport.invoke<void>("cancel"),
    connect(next) {
      client = next;
      if (!listening) {
        listening = true;
        void transport.listen(receive);
      }
      if (handOver && opened.sessionId === info.sessionId) {
        handOver = false;
        for (const message of reopening.release()) receive(message);
      }
      return () => {
        if (client === next) client = null;
      };
    },
    ...(opened.extensions
      ? {
          queue: {
            remove: (promptId: string) => transport.invoke<boolean>("queue_remove", { promptId }),
          },
        }
      : {}),
  });
  return { connection: build(info), info };
}

/** When `@` offers names starting with a dot: once one is typed, or with the rest. */
export type HiddenFiles = "typed" | "always";

/**
 * `@` path completion over the folder `root`, the session's, listed by the
 * Rust side, which leaves out what Git ignores, and names starting with a
 * dot as `hidden` says. A stale query's answer is dropped.
 */
export function pathProvider(
  transport: Transport,
  { root, hidden = "typed" }: { root: string; hidden?: HiddenFiles },
): CompletionProvider {
  return {
    trigger: "@",
    async complete(query, { signal }) {
      const items = await transport.invoke<CompletionItem[]>("complete_path", {
        root,
        query,
        hidden,
      });
      return signal.aborted ? [] : items;
    },
  };
}

/**
 * The Chat's file finder through the Rust side: which paths are there, and
 * the files under the folder `root`, the session's, that a path ends with.
 */
export function fileFinder(transport: Transport, { root }: { root: string }): FileFinder {
  return {
    existing: (paths) => transport.invoke<string[]>("existing_files", { paths }),
    find: (path) => transport.invoke<string[]>("find_files", { root, path }),
  };
}

/** Opening what the user clicks with the system, through the Rust side: files in their app, links in the browser. */
export function systemOpener(transport: Transport = pluginTransport()): {
  openFile(path: string): Promise<void>;
  openLink(url: string): Promise<void>;
} {
  return {
    openFile: (path) => transport.invoke<void>("open_location", { path }),
    openLink: (url) => transport.invoke<void>("open_link", { url }),
  };
}

/** A host's `terminalSignIn` for the Chat: the Rust side runs the method in a terminal. */
export function terminalSignIn(
  transport: Transport = pluginTransport(),
): (method: SignInMethod) => Promise<string | null> {
  return (method) => transport.invoke<string | null>("sign_in_terminal", { methodId: method.id });
}

/** An image file as the Rust side reads it from the file dialog. */
interface PickedFile {
  name: string;
  mimeType: string;
  data: string;
}

/**
 * A `pickImages` for the Chat: the system's file dialog, through the Rust

 * side, and why each file it could not read was refused, for the Chat to list.
 */
export function imagePicker(
  transport: Transport = pluginTransport(),
): () => Promise<Array<File | { refused: string }>> {
  return async () => {
    const picked = await transport.invoke<{ images: PickedFile[]; refused: string[] }>(
      "pick_images",
    );
    return [
      ...picked.images.map((image) => {
        const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0));
        return new File([bytes], image.name, { type: image.mimeType });
      }),
      ...picked.refused.map((why) => ({ refused: why })),
    ];
  };
}

/** Opens an image the user clicked in a window of its own, through the Rust side. */
export function imageWindow(
  transport: Transport = pluginTransport(),
): (image: Record<string, unknown>) => Promise<void> {
  return (image) => transport.invoke<void>("open_image", { image });
}

/**
 * What the system does with an image the Chat shows on its own (a host's
 * `ImageActions` for `<adroit-chat>` and `<adroit-image-viewer>`): opens it
 * in its app, shows it in the file manager, offers it to the share sheet
 * where the system has one, and copies it or its path. The Rust side keeps
 * an image with no file of its own in the app's cache first.
 */
export async function systemImageActions(transport: Transport = pluginTransport()): Promise<{
  openWithApp(image: OpenImage): Promise<void>;
  reveal(image: OpenImage): Promise<void>;
  share?(image: OpenImage, anchor: DOMRect): Promise<void>;
  copyImage(pixels: { width: number; height: number; rgba: Uint8ClampedArray }): Promise<void>;
  copyText(text: string): Promise<void>;
}> {
  const can = await transport.invoke<{ share?: boolean } | null>("image_actions");
  return {
    openWithApp: (image) => transport.invoke<void>("image_open", { image }),
    reveal: (image) => transport.invoke<void>("image_reveal", { image }),
    ...(can?.share
      ? {
          share: (image: OpenImage, anchor: DOMRect) =>
            transport.invoke<void>("image_share", {
              image,
              anchor: { x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height },
            }),
        }
      : {}),
    copyImage: ({ width, height, rgba }) =>
      transport.invoke<void>("copy_image", { width, height, rgba: base64Of(rgba) }),
    copyText: (text) => transport.invoke<void>("copy_text", { text }),
  };
}

/** `bytes` in base64, a chunk at a time: a large image overflows one call's arguments. */
function base64Of(bytes: Uint8ClampedArray): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}
