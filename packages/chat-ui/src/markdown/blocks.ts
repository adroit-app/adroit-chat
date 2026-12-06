import type { MarkdownPolicy } from "./render.ts";

/** A block a library draws on the page, by the key of what it was drawn from. */
export interface Shown<T> {
  key: string;
  node: T;
}

/** What else than its own markup decides how a block is drawn. */
export interface BlockSettings {
  theme: "light" | "dark";
  highlight: MarkdownPolicy["highlight"];
  mermaid: boolean;
}

/** The key a block rendered as `markup` is drawn by under `settings`. */
export function blockKey(markup: string, settings: BlockSettings): string {
  return JSON.stringify([settings.theme, settings.highlight, settings.mermaid, markup]);
}

/**
 * For each block of a new rendering, by its key, the node of the rendering
 * before that drew the same, if one did. Each node goes to one block, the
 * first that asks for it.
 */
export function kept<T>(before: readonly Shown<T>[], keys: readonly string[]): (T | undefined)[] {
  const free = new Map<string, T[]>();
  for (const { key, node } of before) {
    const nodes = free.get(key);
    if (nodes) nodes.push(node);
    else free.set(key, [node]);
  }
  return keys.map((key) => free.get(key)?.shift());
}
