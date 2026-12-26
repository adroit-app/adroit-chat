import type { ContentBlock } from "./acp.ts";
import { type CompletionItem, type CompletionProvider, labelled, linkOf } from "./completion.ts";
import { formatBytes } from "./images.ts";
import { looksLikePath } from "./locations.ts";
import { attachmentsOf, textOf } from "./text.ts";
import { formatDuration } from "./timing.ts";

/** How long a mention's resolve may take before the prompt is refused. */
export const RESOLVE_TIMEOUT_MS = 10_000;

/**
 * How much the resolved mentions of one prompt may come to, as sent: well
 * under what a host such as Adroit takes in one session message.
 */
export const RESOLVED_MAX_BYTES = 8 * 1024 * 1024;

/** What resolving a prompt's mentions came to. */
export type ResolvedMentions =
  | { type: "resolved"; blocks: ContentBlock[] }
  | { type: "refused"; reasons: string[] }
  | { type: "stopped" };

/** Where an accepted item is written in the text: from `start` up to `end`. */
export interface TokenRange {
  start: number;
  end: number;
}

/**
 * Where `written` stands in `text` as a mention of its own: after the start
 * or whitespace, and before the end, whitespace or punctuation.
 */
function occurrences(text: string, written: string): TokenRange[] {
  const found: TokenRange[] = [];
  if (written === "") return found;
  for (let at = text.indexOf(written); at !== -1; at = text.indexOf(written, at + 1)) {
    const end = at + written.length;
    const before = at === 0 || /\s/.test(text[at - 1] as string);
    const after = end === text.length || /[\s.,;:!?)\]}'"]/.test(text[end] as string);
    if (before && after) found.push({ start: at, end });
  }
  return found;
}

/**
 * What Backspace or Delete does at `start`..`end` when it reaches into a
 * token: the whole token taken out, the caret where it began. Null when the
 * key does what it always does: a selection, or no token in reach.
 */
export function tokenEdit(
  text: string,
  start: number,
  end: number,
  key: "Backspace" | "Delete",
  tokens: TokenRange[],
): { text: string; caret: number } | null {
  if (start !== end) return null;
  const token = tokens.find((t) =>
    key === "Backspace" ? t.start < start && start <= t.end : t.start <= start && start < t.end,
  );
  if (!token) return null;
  return { text: text.slice(0, token.start) + text.slice(token.end), caret: token.start };
}

/**
 * The text of the prompt `content`, its `@path` mentions as Markdown links
 * to the files they name. One that climbs out of a folder with `..` links to
 * the file it was sent with, when it was: taken off the path as written, `..`
 * may lead to another file than the one the host listed past a link.
 */
export function linkMentions(content: readonly ContentBlock[], cwd: string | null): string {
  const sent = new Map(
    attachmentsOf(content).flatMap((a) => (a.type === "link" ? [[a.label, a.uri] as const] : [])),
  );
  return textOf(content).replace(
    /(^|\s)@([\w.\/-]*[\w\/])(?=\s|$)/g,
    (whole, space: string, path: string) => {
      const file = path.split("/").includes("..") ? sent.get(`@${path}`) : undefined;
      // Read without the folder too: a relative path may lead out of it.
      const names = looksLikePath(path, cwd) || looksLikePath(path, null) || path.endsWith("/");
      if (!file && !names) return whole;
      return `${space}[@${path}](<${(file ?? path).replace(/[<>]/g, encodeURIComponent)}>)`;
    },
  );
}

interface Mention {
  item: CompletionItem;
  provider: CompletionProvider | null;
}

/**
 * The items accepted in a draft, and the blocks they are sent as: each one
 * still written in the text, as a `resource_link`, or as what its
 * provider's `resolve` reads when the prompt is sent.
 */
export class Mentions {
  readonly #timeout: number;
  readonly #maxBytes: number;
  #accepted: Mention[] = [];
  #running: AbortController | null = null;

  constructor(options: { timeout?: number; maxBytes?: number } = {}) {
    this.#timeout = options.timeout ?? RESOLVE_TIMEOUT_MS;
    this.#maxBytes = options.maxBytes ?? RESOLVED_MAX_BYTES;
  }

  /** Keeps `item`, taken from `provider`, when it stands for something to send. */
  accept(item: CompletionItem, provider: CompletionProvider | null): void {
    if (!item.uri && !provider?.resolve) return;
    this.#accepted.push({ item, provider });
  }

  /** How many items are kept. */
  get size(): number {
    return this.#accepted.length;
  }

  clear(): void {
    this.#accepted = [];
  }

  /** Some item written in `text` is read by its provider before it is sent. */
  needsResolving(text: string): boolean {
    return this.#written(text).some((m) => m.provider?.resolve);
  }

  /** Where the accepted items are written in `text`, in order, each a token of its own. */
  tokens(text: string): TokenRange[] {
    const seen = new Set<string>();
    const all: TokenRange[] = [];
    for (const { item } of this.#accepted) {
      if (seen.has(item.insertText)) continue;
      seen.add(item.insertText);
      all.push(...occurrences(text, item.insertText));
    }
    all.sort((a, b) => a.start - b.start || b.end - a.end);
    return all.filter((t, n) => n === 0 || t.start >= (all[n - 1] as TokenRange).end);
  }

  /** The items written in `text` with a `uri`, as `resource_link`s: what is sent when none needs resolving. */
  links(text: string): ContentBlock[] {
    return this.#written(text).flatMap(({ item }) => (item.uri ? [linkOf(item, item.uri)] : []));
  }

  /** Resolves are running. */
  get resolving(): boolean {
    return this.#running !== null;
  }

  /** Stops the resolves running: their signal is aborted and they come to `stopped`. */
  abort(): void {
    this.#running?.abort();
  }

  /**
   * The blocks the items written in `text` are sent as, or why the prompt
   * cannot be sent. `signal` stops the resolves, as `abort` does.
   */
  async resolve(text: string, signal: AbortSignal): Promise<ResolvedMentions> {
    this.abort();
    const running = new AbortController();
    this.#running = running;
    const stop = () => running.abort();
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop);
    try {
      const results = await Promise.all(
        this.#written(text).map((m) => this.#resolveOne(m, running.signal)),
      );
      if (running.signal.aborted) return { type: "stopped" };
      const reasons = results.flatMap((r) => ("reason" in r ? [r.reason] : []));
      if (reasons.length > 0) return { type: "refused", reasons };
      const blocks = results.flatMap((r) => ("blocks" in r ? r.blocks : []));
      const bytes = new TextEncoder().encode(JSON.stringify(blocks)).length;
      if (bytes > this.#maxBytes) {
        return {
          type: "refused",
          reasons: [
            `The mentions come to ${formatBytes(bytes)}, more than the ${formatBytes(this.#maxBytes)} a prompt can carry`,
          ],
        };
      }
      return { type: "resolved", blocks };
    } finally {
      signal.removeEventListener("abort", stop);
      if (this.#running === running) this.#running = null;
    }
  }

  /** The items still written in `text`, each once. */
  #written(text: string): Mention[] {
    const seen = new Set<string>();
    return this.#accepted.filter(({ item }) => {
      const key = item.uri ?? item.insertText;
      if (seen.has(key) || occurrences(text, item.insertText).length === 0) return false;
      seen.add(key);
      return true;
    });
  }

  async #resolveOne(
    { item, provider }: Mention,
    stopped: AbortSignal,
  ): Promise<{ blocks: ContentBlock[] } | { reason: string }> {
    if (!provider?.resolve) return { blocks: item.uri ? [linkOf(item, item.uri)] : [] };
    const one = new AbortController();
    const stop = () => one.abort();
    stopped.addEventListener("abort", stop);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), this.#timeout);
    });
    const ended = new Promise<"stopped">((resolve) =>
      one.signal.addEventListener("abort", () => resolve("stopped")),
    );
    try {
      const answer = await Promise.race([
        Promise.resolve(provider.resolve(item, { signal: one.signal })),
        late,
        ended,
      ]);
      if (answer === "stopped") return { blocks: [] };
      if (answer === "late") {
        one.abort();
        return {
          reason: `${item.insertText} took longer than ${formatDuration(this.#timeout)} to read`,
        };
      }
      const blocks = Array.isArray(answer) ? answer : [answer];
      return {
        blocks: blocks.map((b) =>
          b.type === "resource" || b.type === "resource_link" ? labelled(b, item) : b,
        ),
      };
    } catch (error) {
      if (one.signal.aborted) return { blocks: [] };
      const why = error instanceof Error ? error.message : String(error);
      return { reason: `${item.insertText} could not be read: ${why}` };
    } finally {
      clearTimeout(timer);
      stopped.removeEventListener("abort", stop);
    }
  }
}
