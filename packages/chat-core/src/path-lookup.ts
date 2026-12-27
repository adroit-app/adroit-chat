import type { FileFinder } from "./resolve.ts";

/** The least time between two requests to the host, in milliseconds. */
const PAUSE = 100;

/**
 * Which paths are there, as the host's finder answered: asked in batches, a
 * path only once, so that a reply can be looked through at every word of it.
 */
export class PathLookup {
  readonly finder: FileFinder;
  readonly #there = new Set<string>();
  readonly #missing = new Set<string>();
  readonly #pending = new Map<string, Promise<void>>();
  #batch: { paths: string[]; answered: Promise<void> } | null = null;
  #lastAsked = Number.NEGATIVE_INFINITY;

  constructor(finder: FileFinder) {
    this.finder = finder;
  }

  /** Whether `path` is there, as far as the host has answered. */
  exists(path: string): boolean {
    return this.#there.has(path);
  }

  /** Asks for those of `paths` not answered yet; resolves once they are, null when all are. */
  ask(paths: Iterable<string>): Promise<void> | null {
    const awaited = new Set<Promise<void>>();
    for (const path of paths) {
      if (this.#there.has(path) || this.#missing.has(path)) continue;
      let answered = this.#pending.get(path);
      if (!answered) {
        this.#batch ??= this.#nextBatch();
        this.#batch.paths.push(path);
        answered = this.#batch.answered;
        this.#pending.set(path, answered);
      }
      awaited.add(answered);
    }
    return awaited.size === 0 ? null : Promise.all(awaited).then(() => undefined);
  }

  /** Forgets the paths that were not there, or that no answer has come for: they may be there by now. */
  recheck(): void {
    this.#missing.clear();
    this.#pending.clear();
    this.#batch = null;
  }

  #nextBatch(): { paths: string[]; answered: Promise<void> } {
    const paths: string[] = [];
    const wait = Math.max(0, this.#lastAsked + PAUSE - performance.now());
    const answered = new Promise<void>((resolve) => setTimeout(resolve, wait)).then(async () => {
      if (this.#batch?.paths === paths) this.#batch = null;
      this.#lastAsked = performance.now();
      let there: string[] = [];
      try {
        there = await this.finder.existing(paths);
      } catch {
        // What cannot be looked for stays text, as without a finder.
      }
      for (const path of there) this.#there.add(path);
      for (const path of paths) {
        if (this.#pending.get(path) !== answered) continue;
        this.#pending.delete(path);
        if (!this.#there.has(path)) this.#missing.add(path);
      }
    });
    return { paths, answered };
  }
}
