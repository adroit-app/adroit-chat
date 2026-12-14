import { formatElapsed } from "@adroit-app/chat-core";

/**
 * How long something has run so far, from `since` (ms since the epoch),
 * counting on once a second while it is in a document. Only its own text
 * changes as it counts: whatever draws it is not drawn again.
 */
export class AdroitElapsed extends HTMLElement {
  static readonly #counting = new Set<AdroitElapsed>();
  static #timer: ReturnType<typeof setInterval> | null = null;

  /** Whether any count is on: the one timer every count shares runs only then. */
  static get ticking(): boolean {
    return AdroitElapsed.#timer !== null;
  }

  #since = 0;
  #format: (ms: number) => string = formatElapsed;

  get since(): number {
    return this.#since;
  }

  set since(since: number) {
    this.#since = since;
    this.#draw();
  }

  /** How a length of time reads: `formatElapsed` unless told otherwise. */
  get format(): (ms: number) => string {
    return this.#format;
  }

  set format(format: (ms: number) => string) {
    this.#format = format;
    this.#draw();
  }

  connectedCallback(): void {
    this.#draw();
    AdroitElapsed.#counting.add(this);
    AdroitElapsed.#timer ??= setInterval(() => {
      for (const count of AdroitElapsed.#counting) count.#draw();
    }, 1000);
  }

  disconnectedCallback(): void {
    AdroitElapsed.#counting.delete(this);
    if (AdroitElapsed.#counting.size > 0 || AdroitElapsed.#timer === null) return;
    clearInterval(AdroitElapsed.#timer);
    AdroitElapsed.#timer = null;
  }

  #draw(): void {
    const text = this.#format(Date.now() - this.#since);
    if (this.textContent !== text) this.textContent = text;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-elapsed": AdroitElapsed;
  }
}

if (!customElements.get("adroit-elapsed")) customElements.define("adroit-elapsed", AdroitElapsed);
