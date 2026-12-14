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
  /**
   * The resource an accepted item stands for, sent beside the text as a
   * `resource_link` unless its provider resolves it.
   */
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
 * streams them in batches. Several providers may share a trigger: each is
 * asked, and their lists are merged.
 */
export interface CompletionProvider {
  trigger: string | RegExp;
  /**
   * The kind prefix it answers among the providers of its trigger: `s`
   * answers `#s:`, and is asked what follows the colon. A bare trigger asks
   * it too, with all that follows the trigger.
   */
  prefix?: string;
  complete(
    query: string,
    context: CompletionContext,
  ): CompletionItems | AsyncIterable<CompletionItem[]>;
  /**
   * What an accepted item stands for, read when the prompt is sent: an ACP
   * `resource` with its content, or any blocks, sent in place of its
   * `resource_link`. The signal is aborted when the send is stopped or runs
   * too long.
   */
  resolve?(
    item: CompletionItem,
    context: CompletionContext,
  ): ContentBlock | ContentBlock[] | Promise<ContentBlock | ContentBlock[]>;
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

/** A provider to ask, and what to ask it. */
export interface CompletionAsk {
  provider: CompletionProvider;
  query: string;
}

/**
 * The providers `trigger` and `query` ask: the one whose prefix the query
 * starts with, given what follows the prefix, or else every provider of the
 * trigger, given the whole query.
 */
export function completionAsks(
  providers: CompletionProvider[],
  trigger: string,
  query: string,
): CompletionAsk[] {
  const of = providers.filter((p) => matches(p.trigger, trigger));
  const prefixed = /^([^:\s]+):(.*)$/s.exec(query);
  if (prefixed) {
    const [, prefix, rest] = prefixed;
    const answering = of.filter((p) => p.prefix === prefix);
    if (answering.length > 0) return answering.map((provider) => ({ provider, query: rest ?? "" }));
  }
  return of.map((provider) => ({ provider, query }));
}

/**
 * The completion the caret is in: a provider's trigger at the start of a
 * line or after whitespace, and what was written after it up to the caret;
 * none when the caret is not in one. `asks` says which providers to ask
 * with what; `provider` is the first of them.
 */
export function findTrigger(
  text: string,
  caret: number,
  providers: CompletionProvider[],
): { provider: CompletionProvider; asks: CompletionAsk[]; start: number; query: string } | null {
  const before = text.slice(0, caret);
  const word = /\S*$/.exec(before)?.[0] ?? "";
  if (word === "") return null;
  const start = caret - word.length;
  const query = word.slice(1);
  const asks = completionAsks(providers, word[0] as string, query);
  const first = asks[0];
  if (!first) return null;
  return { provider: first.provider, asks, start, query };
}

/**
 * The lists several providers answered, as one: grouped by kind, kinds in
 * the order they first come. One provider's list is kept as it is.
 */
export function mergeCompletions(lists: CompletionItem[][]): CompletionItem[] {
  if (lists.length <= 1) return lists[0] ?? [];
  const groups = new Map<string, CompletionItem[]>();
  for (const item of lists.flat()) {
    const group = groups.get(item.kind);
    if (group) group.push(item);
    else groups.set(item.kind, [item]);
  }
  return [...groups.values()].flat();
}

/** All the providers `asks` names answer, merged. */
export async function completeAll(
  asks: CompletionAsk[],
  signal: AbortSignal,
): Promise<CompletionItem[]> {
  return mergeCompletions(
    await Promise.all(
      asks.map(({ provider, query }) => collect(provider.complete(query, { signal }))),
    ),
  );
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
  #sources = new WeakMap<CompletionItem, CompletionProvider>();

  constructor(delay: number, show: (items: CompletionItem[]) => void) {
    this.#delay = delay;
    this.#show = show;
  }

  /** Asks the providers `asks` names, or `provider` with `query`, once typing settles. */
  update(asks: CompletionAsk[]): void;
  update(provider: CompletionProvider, query: string): void;
  update(asks: CompletionAsk[] | CompletionProvider, query = ""): void {
    this.close();
    const all = Array.isArray(asks) ? asks : [{ provider: asks, query }];
    this.#timer = setTimeout(() => void this.#runAll(all), this.#delay);
  }

  /** The provider that listed `item`, for resolving it once it is accepted. */
  sourceOf(item: CompletionItem): CompletionProvider | null {
    return this.#sources.get(item) ?? null;
  }

  close(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#running?.abort();
    this.#running = null;
  }

  async #runAll(asks: CompletionAsk[]): Promise<void> {
    const running = new AbortController();
    this.#running = running;
    const { signal } = running;
    const lists: CompletionItem[][] = asks.map(() => []);
    const show = (n: number, items: CompletionItem[]) => {
      if (signal.aborted) return;
      lists[n] = items;
      const provider = asks[n]?.provider;
      if (provider) for (const item of items) this.#sources.set(item, provider);
      this.#show(mergeCompletions(lists));
    };
    await Promise.all(
      asks.map(({ provider, query }, n) =>
        this.#run(provider, query, signal, (items) => show(n, items)),
      ),
    );
  }

  async #run(
    provider: CompletionProvider,
    query: string,
    signal: AbortSignal,
    show: (items: CompletionItem[]) => void,
  ): Promise<void> {
    try {
      const answer = provider.complete(query, { signal });
      if (Symbol.asyncIterator in Object(answer)) {
        const items: CompletionItem[] = [];
        for await (const batch of answer as AsyncIterable<CompletionItem[]>) {
          if (signal.aborted) return;
          items.push(...batch);
          show([...items]);
        }
        return;
      }
      const items = await (answer as CompletionItems);
      if (!signal.aborted) show(items);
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
    return [linkOf(item, item.uri)];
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

/** Where a block sent for a mention keeps the mention as it was written, to label it by. */
export interface MentionMeta {
  adroitChat?: { mention?: string };
}

/** `item`, accepted and still written, as the `resource_link` sent for it. */
export function linkOf(item: CompletionItem, uri: string): ContentBlock {
  return labelled(
    {
      type: "resource_link",
      uri,
      name: item.insertText.replace(/^@/, ""),
      ...imageTypeOf(uri),
    } as ContentBlock,
    item,
  );
}

/** `block` marked as sent for the mention `item`, unless it is marked already. */
export function labelled(block: ContentBlock, item: CompletionItem): ContentBlock {
  const meta = (block as { _meta?: (Record<string, unknown> & MentionMeta) | null })._meta ?? {};
  if (meta.adroitChat?.mention !== undefined) return block;
  return {
    ...block,
    _meta: { ...meta, adroitChat: { ...meta.adroitChat, mention: item.insertText } },
  } as ContentBlock;
}

/**
 * The commands `/` offers: the host's first, then the agent's, an agent's
 * command the host also has left out, since the host runs that one.
 */
export function withHostCommands(
  agent: AvailableCommand[],
  host: readonly AvailableCommand[],
): AvailableCommand[] {
  if (host.length === 0) return agent;
  const taken = new Set(host.map((c) => c.name));
  return [...host, ...agent.filter((c) => !taken.has(c.name))];
}

/**
 * The host's command `text` is, with what is written after its name; none
 * for a prompt that is not one of `host`'s commands, which goes to the agent.
 */
export function hostCommandOf(
  text: string,
  host: readonly AvailableCommand[],
): { name: string; input: string } | null {
  const found = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!found) return null;
  const [, name, input] = found;
  if (!host.some((c) => c.name === name)) return null;
  return { name: name ?? "", input: (input ?? "").trim() };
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
