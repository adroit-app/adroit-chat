import type {
  ChatClient,
  ChatConnection,
  ContentBlock,
  SessionConfigOption,
} from "@adroit-app/chat-core";

/**
 * What the Chat is connected to before its session starts: the settings the
 * session would start with, and a prompt that starts it.
 */
export interface DraftConnection extends ChatConnection {
  /** Offers the settings the agent would start with, in place of those offered and picked before. */
  offer(options: SessionConfigOption[]): void;
  /** Offers the same settings as read anew, keeping what was picked and is still offered. */
  refresh(options: SessionConfigOption[]): void;
  /** The names of the settings whose pick `refresh` could not keep, until each is picked again. */
  lost(): string[];
  /** Goes on without the picks lost. */
  letGo(): void;
  /** The settings picked by hand, by option id. */
  picked(): Record<string, string>;
  /** Every setting as it is shown, which the session starts with, by option id. */
  shown(): Record<string, string>;
}

/**
 * A connection whose prompt starts the session with it: `start` rejects with
 * why when it did not, and the prompt is refused with that, to be sent again.
 * `onPick` is called with each setting picked.
 */
export function draftConnection(
  start: (prompt: ContentBlock[]) => Promise<void>,
  onPick: (option: SessionConfigOption) => void = () => {},
): DraftConnection {
  // The Chat sends while a prompt is still being sent; only the first may start one.
  let starting = false;
  let options: SessionConfigOption[] = [];
  const picks = new Map<string, string | boolean>();
  const lost = new Map<string, string>();
  let client: ChatClient | undefined;
  const show = (next: SessionConfigOption[]) => {
    options = next;
    client?.sessionUpdate({
      sessionId: "",
      update: { sessionUpdate: "config_option_update", configOptions: next },
    });
  };
  return {
    sessionId: "",
    get configOptions() {
      return options;
    },
    offer(next) {
      picks.clear();
      lost.clear();
      show(next);
    },
    refresh(next) {
      let kept = next;
      for (const [configId, value] of picks) {
        const at = withValue(kept, configId, value);
        if (at) {
          kept = at;
          continue;
        }
        lost.set(configId, options.find((one) => one.configId === configId)?.name ?? configId);
        picks.delete(configId);
      }
      show(kept);
    },
    lost: () => [...lost.values()],
    letGo: () => lost.clear(),
    shown: () =>
      Object.fromEntries(options.map((option) => [option.configId, String(option.currentValue)])),
    picked: () =>
      Object.fromEntries([...picks].map(([configId, value]) => [configId, String(value)])),
    async setConfigOption(configId, value) {
      if (starting) throw new Error("The session is already starting");
      const next = withValue(options, configId, value);
      if (!next) throw new Error("The agent does not offer this choice");
      options = next;
      picks.set(configId, value);
      lost.delete(configId);
      for (const option of options) if (option.configId === configId) onPick(option);
      return options;
    },
    // Images are offered before the agent says whether it takes them: the
    // host finds out once the session has started.
    promptCapabilities: { image: true },
    async prompt({ prompt, idempotencyKey }) {
      if (starting) throw new Error("The session is already starting with the first prompt");
      starting = true;
      try {
        await start(prompt);
      } catch (refused) {
        starting = false;
        throw refused;
      }
      return { messageId: idempotencyKey };
    },
    async cancel() {},
    connect(to) {
      client = to;
      return () => {
        if (client === to) client = undefined;
      };
    },
  };
}

/** `options` with `configId` at `value`; none when the agent does not offer it. */
function withValue(
  options: readonly SessionConfigOption[],
  configId: string,
  value: string | boolean,
): SessionConfigOption[] | null {
  const option = options.find((one) => one.configId === configId);
  if (!option || !offers(option, value)) return null;
  return options.map((one) =>
    one === option ? ({ ...one, currentValue: value } as SessionConfigOption) : one,
  );
}

function offers(option: SessionConfigOption, value: string | boolean): boolean {
  if (option.type === "boolean") return typeof value === "boolean";
  if (option.type !== "select") return false;
  const select = option as Extract<SessionConfigOption, { type: "select" }>;
  return select.options.some((row) =>
    "options" in row ? row.options.some((one) => one.value === value) : row.value === value,
  );
}
