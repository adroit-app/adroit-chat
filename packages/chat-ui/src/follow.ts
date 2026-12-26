/** How close to its end, in pixels, a view still counts as at its end. */
const NEAR = 32;

/** How long after a click a growing view counts as opened by it, in milliseconds. */
const CLICK_GRACE = 400;

/**
 * How far, in pixels, a view can seem to have grown below what is read when
 * nothing came there: `scrollHeight` is rounded to whole pixels, and what
 * moved the part read is not.
 */
const ROUNDING = 1;

/** How far a reader moves the transcript at once. */
export type ScrollAmount = "line" | "half" | "page";

/**
 * How far, in pixels, `amount` moves a view `view` pixels high whose text is
 * `line` pixels a line: a page keeps two lines of the last in sight, as
 * Vim's does, and nothing moves less than a line.
 */
export function scrollStep(amount: ScrollAmount, view: number, line: number): number {
  const step =
    amount === "line" ? line : amount === "half" ? Math.floor(view / 2) : view - 2 * line;
  return Math.max(step, line);
}

/** Where something is, up and down. */
interface Span {
  top: number;
  bottom: number;
}

/**
 * How far to scroll for more of `item`, reading down for 1 and up for -1: up
 * to `step` pixels of what `view` cuts off that way, 0 once none is left.
 */
export function readOn(item: Span, view: Span, direction: 1 | -1, step: number): number {
  const rest = direction > 0 ? item.bottom - view.bottom : view.top - item.top;
  return rest < 1 ? 0 : direction * Math.min(rest, step);
}

/**
 * Keeps a transcript at its newest output while it is read there; marks
 * where output came in while it is read further up, and shows the way back
 * down. A part opened by a click grows the view without moving it, and
 * what grows above the part read, as earlier rows drawn there, does not
 * move it either.
 */
export class Follower {
  readonly #scroller: HTMLElement;
  readonly #inner: HTMLElement;
  readonly #jump: HTMLElement | null;
  readonly #observer: ResizeObserver;
  #height: number;
  /**
   * Whether the view was at the end when last measured: how it is taken
   * still, whatever moved it since, as a view shrunk from under it or a
   * scroll clamped by rows let go above.
   */
  #following = true;
  #client: number;
  /** The last part: what comes after it is new output, or else what is written into it. */
  #last: HTMLElement | null;
  /**
   * What was read at the top of the view, innermost first, each with how far
   * below the view's top it was; and how far the view was scrolled then.
   */
  #anchor: { held: { element: Element; top: number }[]; scrolled: number } | null = null;
  #away = false;
  #from: HTMLElement | null = null;
  #clicked = -Infinity;

  /** Told each time the view grew, shrank or was resized, once it has been measured. */
  readonly #measured: () => void;

  constructor(
    scroller: HTMLElement,
    inner: HTMLElement,
    jump: HTMLElement | null,
    measured: () => void = () => {},
  ) {
    this.#measured = measured;
    this.#scroller = scroller;
    this.#inner = inner;
    this.#jump = jump;
    this.#height = scroller.scrollHeight;
    this.#client = scroller.clientHeight;
    this.#last = this.#lastPart();
    scroller.addEventListener("scroll", this.#onScroll, { passive: true });
    scroller.addEventListener("click", this.#onClick, true);
    jump?.addEventListener("mousedown", (e) => e.preventDefault());
    jump?.addEventListener("click", () => this.toEnd(true));
    this.#observer = new ResizeObserver(() => this.#grown());
    this.#observer.observe(inner);
    this.#observer.observe(scroller);
    scroller.scrollTop = scroller.scrollHeight;
  }

  /**
   * Whether the view follows the newest output: it was at the end when last
   * measured, so output that came since is brought into view, not read back.
   */
  get following(): boolean {
    return this.#following;
  }

  /**
   * Whether the view is shown with too little in it to be scrolled back from
   * its end: all of it is in view, or all but what still counts as the end.
   */
  get short(): boolean {
    const { scrollHeight, clientHeight } = this.#scroller;
    return clientHeight > 0 && scrollHeight - clientHeight <= NEAR;
  }

  /** Goes to the newest output. */
  toEnd(smooth = false): void {
    this.#scroller.scrollTo({
      top: this.#scroller.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }

  /**
   * Measures the view as it is now, making up first for any growth not yet
   * observed. A scroll can come between the growth and its observation: the
   * view read before then is still where the growth left it, the part read
   * pushed down by whatever came above.
   */
  settle(): void {
    if (
      this.#scroller.scrollHeight !== this.#height ||
      this.#scroller.clientHeight !== this.#client
    ) {
      this.#grown();
      return;
    }
    this.#keep();
    this.#following = this.#atEnd(this.#height);
  }

  dispose(): void {
    this.#observer.disconnect();
    this.#scroller.removeEventListener("scroll", this.#onScroll);
    this.#scroller.removeEventListener("click", this.#onClick, true);
  }

  #parts(): NodeListOf<HTMLElement> {
    return this.#inner.querySelectorAll<HTMLElement>(":scope > .part");
  }

  #lastPart(): HTMLElement | null {
    const parts = this.#parts();
    return parts[parts.length - 1] ?? null;
  }

  #atEnd(height: number): boolean {
    return this.#scroller.scrollTop + this.#scroller.clientHeight >= height - NEAR;
  }

  #show(): void {
    this.#jump?.classList.toggle("on", this.#away);
  }

  /** Goes to the oldest output drawn, as it is now. */
  toStart(): void {
    this.settle();
    this.#scroller.scrollTop = 0;
    this.settle();
  }

  /**
   * Remembers what is read at the top of the view, and where: the first part
   * in view, found by halves, the parts lying in order; and, within it, the
   * innermost element in view, so what grows in the part above it is made up
   * for too.
   */
  #keep(): void {
    const top = this.#scroller.getBoundingClientRect().top;
    const parts = this.#parts();
    let low = 0;
    let high = parts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((parts[mid] as HTMLElement).getBoundingClientRect().bottom > top) high = mid;
      else low = mid + 1;
    }
    const part = parts[low];
    if (!part) {
      this.#anchor = null;
      return;
    }
    let inner: Element = part;
    for (let child = inner.firstElementChild; child; ) {
      if (child.getBoundingClientRect().bottom > top) {
        inner = child;
        child = child.firstElementChild;
      } else {
        child = child.nextElementSibling;
      }
    }
    const at = (e: Element) => ({ element: e, top: e.getBoundingClientRect().top - top });
    this.#anchor = {
      held: inner === part ? [at(part)] : [at(inner), at(part)],
      scrolled: this.#scroller.scrollTop,
    };
  }

  /**
   * Puts what was read back where it was in the view, whatever grew above
   * it; how far the view moved for it.
   */
  #hold(): number {
    const anchor = this.#anchor;
    const held = anchor?.held.find((h) => h.element.isConnected);
    if (!anchor || !held) return 0;
    const top =
      held.element.getBoundingClientRect().top - this.#scroller.getBoundingClientRect().top;
    // A scroll whose event has yet to come moved it too, and is left as it is.
    const moved = top - held.top + (this.#scroller.scrollTop - anchor.scrolled);
    if (Math.abs(moved) < 1) return 0;
    this.#scroller.scrollTop += moved;
    return moved;
  }

  // Back at the end, what came in has been seen; the mark stays until the
  // view next leaves, so what came in stays told apart.
  #onScroll = (): void => {
    this.settle();
    if (this.#away && this.#atEnd(this.#scroller.scrollHeight)) {
      this.#away = false;
      this.#show();
    }
  };

  #onClick = (): void => {
    this.#clicked = performance.now();
  };

  /** The first part of the output that came: one after what was the last, or else the last, written into. */
  #came(): HTMLElement | null {
    const last = this.#lastPart();
    if (last === this.#last) return last;
    const after = this.#last?.isConnected ? this.#last.nextElementSibling : null;
    return after instanceof HTMLElement ? after : last;
  }

  #grown(): void {
    if (performance.now() - this.#clicked < CLICK_GRACE) {
      // Opened by a click: left where it was opened to be read. What grew
      // above the part read, as rows drawn there, was no click's doing.
      this.#hold();
    } else if (this.#following) {
      this.#scroller.scrollTop = this.#scroller.scrollHeight;
    } else {
      // What grew above the part read moved the view to keep it; the rest grew below it.
      const below = this.#scroller.scrollHeight - this.#height - this.#hold();
      const came = below > ROUNDING ? this.#came() : null;
      if (came) {
        if (!this.#away) {
          this.#away = true;
          for (const p of this.#inner.querySelectorAll("[data-new-from]")) {
            p.removeAttribute("data-new-from");
          }
          this.#from = came;
        }
        this.#from?.setAttribute("data-new-from", "");
        this.#show();
      }
    }
    this.#height = this.#scroller.scrollHeight;
    this.#client = this.#scroller.clientHeight;
    this.#following = this.#atEnd(this.#height);
    this.#last = this.#lastPart();
    this.#keep();
    this.#measured();
  }
}
