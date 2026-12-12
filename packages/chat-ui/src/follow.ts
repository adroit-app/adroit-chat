/** How close to its end, in pixels, a view still counts as at its end. */
const NEAR = 32;

/** How long after a click a growing view counts as opened by it, in milliseconds. */
const CLICK_GRACE = 400;

/**
 * Keeps a transcript at its newest output while it is read there; marks
 * where output came in while it is read further up, and shows the way back
 * down. A part opened by a click grows the view without moving it.
 */
export class Follower {
  readonly #scroller: HTMLElement;
  readonly #inner: HTMLElement;
  readonly #jump: HTMLElement | null;
  readonly #observer: ResizeObserver;
  #height: number;
  /** How tall the view was, which what sits under it can take from. */
  #client: number;
  #count: number;
  #away = false;
  #from: number | null = null;
  #clicked = -Infinity;

  constructor(scroller: HTMLElement, inner: HTMLElement, jump: HTMLElement | null) {
    this.#scroller = scroller;
    this.#inner = inner;
    this.#jump = jump;
    this.#height = scroller.scrollHeight;
    this.#client = scroller.clientHeight;
    this.#count = this.#parts().length;
    scroller.addEventListener("scroll", this.#onScroll, { passive: true });
    scroller.addEventListener("click", this.#onClick, true);
    jump?.addEventListener("mousedown", (e) => e.preventDefault());
    jump?.addEventListener("click", () => this.toEnd(true));
    this.#observer = new ResizeObserver(() => this.#grown());
    this.#observer.observe(inner);
    this.#observer.observe(scroller);
    scroller.scrollTop = scroller.scrollHeight;
  }

  /** Goes to the newest output. */
  toEnd(smooth = false): void {
    this.#scroller.scrollTo({
      top: this.#scroller.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }

  dispose(): void {
    this.#observer.disconnect();
    this.#scroller.removeEventListener("scroll", this.#onScroll);
    this.#scroller.removeEventListener("click", this.#onClick, true);
  }

  #parts(): NodeListOf<HTMLElement> {
    return this.#inner.querySelectorAll<HTMLElement>(":scope > .part");
  }

  #atEnd(height: number, client = this.#scroller.clientHeight): boolean {
    return this.#scroller.scrollTop + client >= height - NEAR;
  }

  #show(): void {
    this.#jump?.classList.toggle("on", this.#away);
  }

  // Back at the end, what came in has been seen; the mark stays until the
  // view next leaves, so what came in stays told apart.
  #onScroll = (): void => {
    if (this.#away && this.#atEnd(this.#scroller.scrollHeight)) {
      this.#away = false;
      this.#show();
    }
  };

  #onClick = (): void => {
    this.#clicked = performance.now();
  };

  #grown(): void {
    const height = this.#scroller.scrollHeight;
    if (performance.now() - this.#clicked < CLICK_GRACE) {
      // Opened by a click: left where it was opened to be read.
    } else if (this.#atEnd(this.#height, this.#client)) {
      this.#scroller.scrollTop = height;
    } else if (height > this.#height) {
      const parts = this.#parts();
      if (!this.#away) {
        this.#away = true;
        for (const p of this.#inner.querySelectorAll("[data-new-from]")) {
          p.removeAttribute("data-new-from");
        }
        // The first part that came, or else the one written into.
        this.#from = parts.length > this.#count ? this.#count : Math.max(this.#count - 1, 0);
      }
      const first = this.#from === null ? undefined : parts[this.#from];
      first?.setAttribute("data-new-from", "");
      this.#show();
    }
    this.#height = height;
    this.#client = this.#scroller.clientHeight;
    this.#count = this.#parts().length;
  }
}
