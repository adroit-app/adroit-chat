import type { SessionConfigOption } from "@adroit-app/chat-core";

interface Known {
  /** The folder; empty for the scratch folder. */
  folder: string;
  options: SessionConfigOption[];
}

/** The folders kept for each agent. */
const FOLDERS = 16;

/**
 * The settings each agent last offered before a session, kept by the page's
 * storage to show at once: reading them starts the agent, which takes seconds.
 */
export class KnownOptions {
  readonly #storage: Pick<Storage, "getItem" | "setItem">;

  constructor(storage: Pick<Storage, "getItem" | "setItem">) {
    this.#storage = storage;
  }

  /** What `agent` last offered in `folder`, or else in the folder it was last asked in. */
  get(agent: string, folder: string): SessionConfigOption[] {
    const known = this.#read(agent);
    return (known.find((one) => one.folder === folder) ?? known[0])?.options ?? [];
  }

  put(agent: string, folder: string, options: SessionConfigOption[]): void {
    const others = this.#read(agent).filter((one) => one.folder !== folder);
    const known: Known[] = [{ folder, options }, ...others].slice(0, FOLDERS);
    try {
      this.#storage.setItem(keyOf(agent), JSON.stringify(known));
    } catch (error) {
      console.debug("The agent's options are not kept", error);
    }
  }

  #read(agent: string): Known[] {
    try {
      const stored: unknown = JSON.parse(this.#storage.getItem(keyOf(agent)) ?? "null");
      return Array.isArray(stored) ? stored.filter(isKnown) : [];
    } catch (error) {
      console.debug("The options kept for the agent could not be read", error);
      return [];
    }
  }
}

function keyOf(agent: string): string {
  return `adroit-chat.options.${agent}`;
}

function isKnown(one: unknown): one is Known {
  return (
    typeof one === "object" &&
    one !== null &&
    "folder" in one &&
    typeof one.folder === "string" &&
    "options" in one &&
    Array.isArray(one.options) &&
    one.options.every(isOption)
  );
}

function isOption(one: unknown): boolean {
  return typeof one === "object" && one !== null && "configId" in one && "type" in one;
}
