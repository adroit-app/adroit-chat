import type { AvailableCommand, ContentBlock } from "./acp.ts";
import type { IMAGE_TYPES } from "./images.ts";

/** What a completion offers. */
export interface CompletionItem {
  /** How the item is listed. */
  label: string;
  /** What replaces the trigger and the query when it is accepted, trigger included. */
  insertText: string;
  /** A line about it, such as a command's description or a file's folder. */
  detail?: string;
  kind: "command" | "skill" | "file" | "directory" | (string & {});
  /** A placeholder for what the item takes after it, such as a command's input. */
  hint?: string;
  /** The resource an accepted path stands for, sent beside the text as a `resource_link`. */
  uri?: string;
}

/** What a provider is told besides the query. */
export interface CompletionContext {
  /** Aborted when the query is stale: the user typed on, or closed the list. */
  signal: AbortSignal;
}

export type CompletionItems = CompletionItem[] | Promise<CompletionItem[]>;

/**
 * A source of completions for what follows `trigger`, written at the start
 * of a line or after whitespace. It answers with the items at once, or
 * streams them in batches.
 */
export interface CompletionProvider {
  trigger: string | RegExp;
  complete(
    query: string,
    context: CompletionContext,
  ): CompletionItems | AsyncIterable<CompletionItem[]>;
}

/** Where a completion is in the text: the trigger at `start`, the query up to `end`. */
export interface CompletionRange {
  start: number;
  end: number;
}

function matches(trigger: string | RegExp, char: string): boolean {
  return typeof trigger === "string"
    ? trigger === char
    : new RegExp(`^(?:${trigger.source})$`, trigger.flags.replace("g", "")).test(char);
}

/**
 * The completion the caret is in: a provider's trigger at the start of a
 * line or after whitespace, and what was written after it up to the caret;
 * none when the caret is not in one.
 */
export function findTrigger(
  text: string,
  caret: number,
  providers: CompletionProvider[],
): { provider: CompletionProvider; start: number; query: string } | null {
  const before = text.slice(0, caret);
  const word = /\S*$/.exec(before)?.[0] ?? "";
  if (word === "") return null;
  const start = caret - word.length;
  const provider = providers.find((p) => matches(p.trigger, word[0] as string));
  if (!provider) return null;
  return { provider, start, query: word.slice(1) };
}

/**
 * `text` with `item` accepted over `range`: followed by a space, or, for a
 * directory, left open so completing goes on inside it (`again`).
 */
export function accept(
  text: string,
  range: CompletionRange,
  item: CompletionItem,
): { text: string; caret: number; again: boolean } {
  const again = item.kind === "directory";
  const inserted = again ? item.insertText : `${item.insertText} `;
  return {
    text: text.slice(0, range.start) + inserted + text.slice(range.end),
    caret: range.start + inserted.length,
    again,
  };
}

/** All a provider answers for `query`, its batches joined. */
export async function collect(
  answer: CompletionItems | AsyncIterable<CompletionItem[]>,
): Promise<CompletionItem[]> {
  if (Symbol.asyncIterator in Object(answer)) {
    const items: CompletionItem[] = [];
    for await (const batch of answer as AsyncIterable<CompletionItem[]>) items.push(...batch);
    return items;
  }
  return answer as CompletionItems;
}

/**
 * The agent's slash commands, as `/` completes them: each with its
 * description and the hint of what it takes. acp-adapter lists Claude
 * Code's skills among them the same way, unmarked.
 */
export function commandProvider(commands: () => AvailableCommand[]): CompletionProvider {
  return {
    trigger: "/",
    complete(query) {
      const typed = query.toLowerCase();
      return commands()
        .filter((c) => c.name.toLowerCase().startsWith(typed))
        .map((c) => {
          const hint = hintOf(c);
          return {
            label: `/${c.name}`,
            insertText: `/${c.name}`,
            ...(c.description ? { detail: c.description } : {}),
            kind: "command",
            ...(hint ? { hint } : {}),
          };
        });
    },
  };
}

/**
 * Runs a provider for the query being written: once the typing has settled
 * for `delay` ms, aborting the query before it, and shows only the latest
 * query's items, as they come.
 */
export class Completer {
  readonly #delay: number;
  readonly #show: (items: CompletionItem[]) => void;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running: AbortController | null = null;

  constructor(delay: number, show: (items: CompletionItem[]) => void) {
    this.#delay = delay;
    this.#show = show;
  }

  update(provider: CompletionProvider, query: string): void {
    this.close();
    this.#timer = setTimeout(() => void this.#run(provider, query), this.#delay);
  }

  close(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#running?.abort();
    this.#running = null;
  }

  async #run(provider: CompletionProvider, query: string): Promise<void> {
    const running = new AbortController();
    this.#running = running;
    const { signal } = running;
    try {
      const answer = provider.complete(query, { signal });
      if (Symbol.asyncIterator in Object(answer)) {
        const items: CompletionItem[] = [];
        for await (const batch of answer as AsyncIterable<CompletionItem[]>) {
          if (signal.aborted) return;
          items.push(...batch);
          this.#show([...items]);
        }
        return;
      }
      const items = await (answer as CompletionItems);
      if (!signal.aborted) this.#show(items);
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

/**
 * The accepted paths still written in `text`, as ACP `resource_link` blocks
 * to send beside it, each to an image file with its image type, so that the
 * agent side can give the agent the picture.
 */
export function resourceLinks(text: string, accepted: CompletionItem[]): ContentBlock[] {
  const seen = new Set<string>();
  return accepted.flatMap((item) => {
    if (!item.uri || seen.has(item.uri) || !text.includes(item.insertText)) return [];
    seen.add(item.uri);
    return [
      {
        type: "resource_link",
        uri: item.uri,
        name: item.insertText.replace(/^@/, ""),
        ...imageTypeOf(item.uri),
      } as ContentBlock,
    ];
  });
}

const IMAGE_EXTENSIONS: Record<string, (typeof IMAGE_TYPES)[number]> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** The image type the file `uri` names by its extension, as a link's `mimeType`. */
function imageTypeOf(uri: string): { mimeType?: string } {
  const name = uri.split(/[?#]/, 1)[0]?.split("/").pop() ?? "";
  const extension = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  const mimeType = extension === undefined ? undefined : IMAGE_EXTENSIONS[extension];
  return mimeType ? { mimeType } : {};
}

function hintOf(command: AvailableCommand): string | undefined {
  return (command as { input?: { hint?: string } | null }).input?.hint;
}

/**
 * What the command `draft` begins with takes, while nothing is written after
 * it yet: shown faint after the caret, never written into the draft, so
 * sending what was accepted does not send the placeholder too.
 */
export function argumentHint(draft: string, commands: AvailableCommand[]): string | null {
  const name = /^\/(\S+) $/.exec(draft)?.[1];
  if (name === undefined) return null;
  const command = commands.find((c) => c.name === name);
  return (command && hintOf(command)) || null;
}
