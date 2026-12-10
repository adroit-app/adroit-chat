import { type Entry, textOf } from "@adroit-app/chat-core";

/** User prompt text in transcript order; attachments are not recreated. */
export function promptTexts(entries: readonly Entry[]): string[] {
  return entries.flatMap((entry) => {
    if (entry.kind !== "user") return [];
    const text = textOf(entry.content);
    return text.trim() ? [text] : [];
  });
}

/** A browse keeps its starting draft and transcript, even as new messages arrive. */
export class PromptRecall {
  #history: readonly string[] | undefined;
  #index = 0;
  #unfinished = "";

  get active(): boolean {
    return this.#history !== undefined;
  }

  previous(current: string, history: readonly string[]): string | undefined {
    if (!this.#history) {
      if (history.length === 0) return undefined;
      this.#history = history.slice();
      this.#index = history.length;
      this.#unfinished = current;
    }
    if (this.#index === 0) return undefined;
    return this.#history[--this.#index];
  }

  next(): string | undefined {
    if (!this.#history) return undefined;
    if (++this.#index < this.#history.length) return this.#history[this.#index];
    const unfinished = this.#unfinished;
    this.reset();
    return unfinished;
  }

  reset(): void {
    this.#history = undefined;
    this.#index = 0;
    this.#unfinished = "";
  }
}
