import type { ScrollAmount } from "./follow.ts";

/** What a key pressed in the focused transcript asks of it. */
export type TranscriptAction =
  | { type: "move"; by: 1 | -1 }
  | { type: "first" }
  | { type: "last" }
  | { type: "scroll"; amount: ScrollAmount; direction: 1 | -1 }
  | { type: "place"; at: "top" | "center" | "bottom" }
  | { type: "prompt"; direction: 1 | -1 }
  | { type: "search"; direction: 1 | -1 }
  | { type: "next"; direction: 1 | -1 }
  | { type: "open" }
  | { type: "fold" }
  | { type: "toggle" }
  | { type: "openAll" }
  | { type: "foldAll" }
  | { type: "yank" }
  | { type: "select" }
  | { type: "input" }
  | { type: "leave" };

/** What a key press says of itself. */
export interface TranscriptPress {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const SINGLE: Record<string, TranscriptAction> = {
  j: { type: "move", by: 1 },
  ArrowDown: { type: "move", by: 1 },
  k: { type: "move", by: -1 },
  ArrowUp: { type: "move", by: -1 },
  G: { type: "last" },
  End: { type: "last" },
  Home: { type: "first" },
  PageDown: { type: "scroll", amount: "page", direction: 1 },
  PageUp: { type: "scroll", amount: "page", direction: -1 },
  "/": { type: "search", direction: 1 },
  "?": { type: "search", direction: -1 },
  n: { type: "next", direction: 1 },
  N: { type: "next", direction: -1 },
  Enter: { type: "open" },
  l: { type: "open" },
  h: { type: "fold" },
  V: { type: "select" },
  i: { type: "input" },
  a: { type: "input" },
  o: { type: "input" },
  I: { type: "input" },
  A: { type: "input" },
  q: { type: "leave" },
  Escape: { type: "leave" },
};

const CTRL: Record<string, TranscriptAction> = {
  d: { type: "scroll", amount: "half", direction: 1 },
  u: { type: "scroll", amount: "half", direction: -1 },
  f: { type: "scroll", amount: "page", direction: 1 },
  b: { type: "scroll", amount: "page", direction: -1 },
  e: { type: "scroll", amount: "line", direction: 1 },
  y: { type: "scroll", amount: "line", direction: -1 },
};

/** Keys that wait for a second, and what each second makes of them. */
const DOUBLE: Record<string, Record<string, TranscriptAction>> = {
  g: { g: { type: "first" } },
  z: {
    z: { type: "place", at: "center" },
    t: { type: "place", at: "top" },
    b: { type: "place", at: "bottom" },
    a: { type: "toggle" },
    o: { type: "open" },
    c: { type: "fold" },
    R: { type: "openAll" },
    M: { type: "foldAll" },
  },
  y: { y: { type: "yank" } },
  "[": { "[": { type: "prompt", direction: -1 } },
  "]": { "]": { type: "prompt", direction: 1 } },
};

/** Keys that only hold a modifier, pressed on their way to the key they modify. */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "AltGraph"]);

/**
 * Reads the keys pressed in the focused transcript as Vim reads them in
 * normal mode: each press is an action, a first key waiting for its second
 * (`"pending"`), or none of the transcript's (`null`), which it leaves to
 * whoever else takes it.
 */
export class TranscriptKeys {
  #first: string | null = null;

  /** A first key waits for its second. */
  get pending(): boolean {
    return this.#first !== null;
  }

  /** Read with `selecting` while items are selected, where `y` copies them at once. */
  read(press: TranscriptPress, selecting: boolean): TranscriptAction | "pending" | null {
    // The Shift that types a second key's capital comes between the two.
    if (MODIFIERS.has(press.key)) return null;
    const first = this.#first;
    this.#first = null;
    if (press.metaKey || press.altKey) return null;
    if (press.ctrlKey) return first === null ? (CTRL[press.key] ?? null) : null;
    if (first !== null) return DOUBLE[first]?.[press.key] ?? null;
    if (selecting && press.key === "y") return { type: "yank" };
    if (press.key in DOUBLE) {
      this.#first = press.key;
      return "pending";
    }
    return SINGLE[press.key] ?? null;
  }

  /** Forgets a first key that waits. */
  reset(): void {
    this.#first = null;
  }
}
