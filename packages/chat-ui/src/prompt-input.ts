import type { CSSResultOrNative } from "lit";

/**
 * The text of a prompt input, its caret and the selection's other end, the
 * anchor, both offsets in UTF-16 code units.
 */
export interface PromptState {
  readonly text: string;
  readonly caret: number;
  /** Where the selection starts, the caret at its other end; the caret again with nothing selected. */
  readonly anchor: number;
  /** The user is inserting text now; false in a mode that does not, such as Neovim's normal mode. */
  readonly inserting: boolean;
}

/** A range of the text, in UTF-16 code units, drawn as a mention token. */
export interface MarkRange {
  readonly from: number;
  readonly to: number;
  /** What a click on it opens, told beside the pointer; without it, a click only moves the caret. */
  readonly opens?: string;
}

/** Whether the text can be written: `readonly` while what it mentions is read, `disabled` with no session. */
export type PromptEditable = "editable" | "readonly" | "disabled";

/** Dispatched on a `PromptInput` when the user changes its text or moves its caret. */
export class PromptChangeEvent extends Event {
  readonly state: PromptState;

  constructor(state: PromptState) {
    super("prompt-change");
    this.state = state;
  }
}

/** Dispatched on a `PromptInput` when the user clicks a marked range that opens something. */
export class PromptOpenEvent extends Event {
  /** The text of the range. */
  readonly reference: string;

  constructor(reference: string) {
    super("prompt-open");
    this.reference = reference;
  }
}

/** Whether `event` is a plain click: one with a modifier, or one that ends a word's selection, is the text's. */
export function isPlainClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    event.detail <= 1 &&
    !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
  );
}

/** The selected range of `state`, start before end; empty at the caret with nothing selected. */
export function selectionOf(state: PromptState): MarkRange {
  return {
    from: Math.min(state.caret, state.anchor),
    to: Math.max(state.caret, state.anchor),
  };
}

/**
 * Where the Chat takes the text of a prompt from: it holds the text and the
 * caret, says when the user changes them with `prompt-change`, applies the
 * edits the Chat asks for, draws the tokens and the hint it is given, and
 * says with `prompt-open` when the user clicks a token that opens something.
 * A `keydown` or `paste` on `element` the Chat acts on is prevented before
 * the input sees it, and the input leaves such an event alone. Once it can
 * no longer be written in, it dispatches `prompt-closed`, and the Chat goes
 * back to its built-in input.
 */
export interface PromptInput extends EventTarget {
  /** Where the text is written; the Chat puts it in its composer. */
  readonly element: HTMLElement;
  /** What within `element` takes the focus and the keys; the Chat ties its completion list to it. */
  readonly field: HTMLElement;
  readonly state: PromptState;
  /** Replaces the text, the caret at `caret`, or at the end. */
  set(text: string, caret?: number): void;
  /** Replaces `from`..`to` with `text`, the caret after it. */
  replace(from: number, to: number, text: string): void;
  /** Draws these ranges as mention tokens, until the next call. */
  marks(ranges: readonly MarkRange[]): void;
  /** Draws `text` faintly after the text, never in it; nothing for null. */
  hint(text: string | null): void;
  /** Shown while the text is empty. */
  placeholder(text: string): void;
  editable(state: PromptEditable): void;
  focus(): void;
  /** Styles the Chat adds to its own, for `element`, which it draws in its shadow root. */
  readonly styles?: readonly CSSResultOrNative[];
}
