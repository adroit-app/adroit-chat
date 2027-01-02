/** How close to its end, in pixels, a view still counts as at its end. */
const NEAR = 32;

/** How long after a click a growing view counts as opened by it, in milliseconds. */
const CLICK_GRACE = 400;

/** How far, in pixels, a place or a height can be off for being rounded, in some engines, to whole pixels. */
const ROUNDING = 1;

/** How far, in pixels, WebKit scrolls a view at its end back at a layout in spite of the floor, for rounding its height. */
const SLIP = 3;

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

/** Whether `element` lies where it is laid out: an icon that turns, or what is animated, is measured elsewhere each time. */
function isStill(element: Element): boolean {
  return element instanceof HTMLElement && element.getAnimations().length === 0;
}

/** Something read, and how far below the view's top it is to stay. */
interface Held {
  element: Element;
  top: number;
}

/**
 * Keeps a transcript at its newest output while it is read there. Once the
 * reader scrolled away from the end, keeps what is read where it is, whatever
 * is added, removed or resized around it, until they scroll back down; marks
 * where output came in meanwhile, and shows the way back down. A part opened
 * by a click grows the view without moving it.
 */
export class Follower {
  readonly #scroller: HTMLElement;
  readonly #inner: HTMLElement;
  /**
   * What `#inner` is in, kept as high as it was last measured, or as what is read needs
   * to stay in place. Otherwise the browser scrolls the view back whenever
   * the parts shrink, even between two changes, and that could not be told
   * from the reader's own scrolling.
   */
  readonly #floor: HTMLElement;
  readonly #jump: HTMLElement | null;
  readonly #observer: ResizeObserver;
  #height = 0;
  #client = 0;
  /**
   * Whether the reader is at the end: only their own scrolling changes it,
   * never what the view was moved by, as a scroll clamped by parts that shrank.
   */
  #following = true;
  /** How far the view was scrolled when that was last told. */
  #at = 0;
  /** The last part: what comes after it is new output, or else what is written into it. */
  #last: HTMLElement | null = null;
  #lastHeight = 0;
  /**
   * What was read at the top of the view, and how far the view was scrolled
   * then: the innermost element there and those it is in, up to its part;
   * then, for when none of those is left to read, the parts below it in view.
   */
  #anchor: { within: Held[]; below: Held[]; scrolled: number } | null = null;
  #hidden = false;
  /** Runs once the draws that come at once are over; none between them. */
  #burst: ReturnType<typeof setTimeout> | null = null;
  /** What was drawn at the end has yet to be measured. */
  #unmeasured = false;
  #away = false;
  #from: HTMLElement | null = null;
  #clicked = -Infinity;

  /** Told each time the view grew, shrank or was resized, once it has been measured. */
  readonly #measured: () => void;

  constructor(
    scroller: HTMLElement,
    inner: HTMLElement,
    floor: HTMLElement,
    jump: HTMLElement | null,
    measured: () => void = () => {},
  ) {
    this.#measured = measured;
    this.#scroller = scroller;
    this.#inner = inner;
    this.#floor = floor;
    this.#jump = jump;
    scroller.addEventListener("scroll", this.#onScroll, { passive: true });
    scroller.addEventListener("click", this.#onClick, true);
    jump?.addEventListener("mousedown", (e) => e.preventDefault());
    jump?.addEventListener("click", () => this.toEnd(true));
    this.#observer = new ResizeObserver(() => {
      this.settle();
      this.#measured();
    });
    this.#observer.observe(inner);
    this.#observer.observe(scroller);
    scroller.scrollTop = scroller.scrollHeight;
    this.#remember();
  }

  /**
   * Whether the view follows the newest output: the reader has not scrolled
   * away from the end, so output that comes is brought into view.
   */
  get following(): boolean {
    return this.#following;
  }

  /**
   * Whether the view is shown with too little in it to be scrolled back from
   * its end: all of it is in view, or all but what still counts as the end.
   */
  get short(): boolean {
    const { clientHeight } = this.#scroller;
    return clientHeight > 0 && this.#contentHeight() - clientHeight <= NEAR;
  }

  /** Goes to the newest output. */
  toEnd(smooth = false): void {
    if (!smooth) {
      this.settle();
      this.#following = true;
      this.#toBottom();
      this.#seen();
      this.#remember();
      return;
    }
    this.#scroller.scrollTo({ top: this.#scroller.scrollHeight, behavior: "smooth" });
  }

  /** Goes to the oldest output drawn, as it is now. */
  toStart(): void {
    this.settle();
    this.#scroller.scrollTop = 0;
    this.settle();
  }

  /**
   * Measures the view as it is now, making up for whatever changed in it
   * since, and takes what else moved it for the reader's own scrolling.
   */
  settle(): void {
    this.#settleDrawn();
    this.#place(this.#scrolledBy());
  }

  /** Takes in what the reader scrolled, before the Chat draws itself anew. */
  drawing(): void {
    if (!this.#unmeasured) this.settle();
  }

  /**
   * Puts the view right once the Chat drew itself anew. The reader scrolls
   * nothing meanwhile: whatever moved the view was the browser, at a layout
   * of what was half drawn. At the end, where nothing read has to be kept in
   * place, draws that come at once, as of a session replayed, are measured
   * together after the first: measuring lays the whole transcript out.
   */
  drawn(): void {
    if (!this.#following || this.#burst === null) this.#place(0);
    else this.#unmeasured = true;
    this.#burst ??= setTimeout(() => {
      this.#burst = null;
      this.#settleDrawn();
    });
  }

  #settleDrawn(): void {
    if (!this.#unmeasured) return;
    this.#unmeasured = false;
    // The floor keeps the browser from scrolling further back: more than that
    // was the reader. Less cannot be told apart, nor does a higher floor
    // prevent it: it is undone, and the reader's next scroll counts.
    const by = this.#scrolledBy();
    this.#place(by < -SLIP ? by : 0);
  }

  dispose(): void {
    if (this.#burst !== null) clearTimeout(this.#burst);
    this.#observer.disconnect();
    this.#scroller.removeEventListener("scroll", this.#onScroll);
    this.#scroller.removeEventListener("click", this.#onClick, true);
  }

  #parts(): HTMLElement[] {
    return [...this.#inner.querySelectorAll<HTMLElement>(":scope > .part")];
  }

  /** The last part the agent or the conversation holds: a queued prompt waits after whatever comes. */
  #lastPart(): HTMLElement | null {
    let last = this.#inner.lastElementChild;
    while (last && !last.matches(".part:not(.queued-msg)")) last = last.previousElementSibling;
    return last instanceof HTMLElement ? last : null;
  }

  /** How much the scroller pads what it holds, above and below. */
  #padding(): number {
    const { paddingTop, paddingBottom } = getComputedStyle(this.#scroller);
    return (Number.parseFloat(paddingTop) || 0) + (Number.parseFloat(paddingBottom) || 0);
  }

  /**
   * How high what the view holds is, whatever the floor keeps it at. Measured
   * from the floor's top, not from `scrollTop`, which WebKit rounds.
   */
  #contentHeight(): number {
    const end =
      this.#inner.getBoundingClientRect().bottom - this.#floor.getBoundingClientRect().top;
    return end + this.#padding();
  }

  /** How far the view is scrolled, one pulled past either end as on it. */
  #scrolled(): number {
    const { scrollTop, scrollHeight, clientHeight } = this.#scroller;
    return Math.max(0, Math.min(scrollTop, scrollHeight - clientHeight));
  }

  /** How far the reader scrolled since the view was last remembered. */
  #scrolledBy(): number {
    // A view shown again may have lost its place, which was no scroll of the reader's.
    if (this.#hidden) return 0;
    const before = this.#anchor?.scrolled ?? 0;
    const now = this.#scrolled();
    const { scrollHeight, clientHeight } = this.#scroller;
    const end = scrollHeight - clientHeight;
    // A view made higher is scrolled back by the browser, where it reached past the end.
    const pushed = clientHeight !== this.#client && before > end && now >= end - 1;
    return pushed ? 0 : now - before;
  }

  /** Remembers what is read at the top of the view, where it is but for `off`, which the view could not be moved by. */
  #keep(off: number): void {
    const view = this.#scroller.getBoundingClientRect();
    const parts = this.#parts();
    let low = 0;
    let high = parts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((parts[mid] as HTMLElement).getBoundingClientRect().bottom > view.top) high = mid;
      else low = mid + 1;
    }
    const scrolled = this.#scrolled();
    const part = parts[low];
    if (!part) {
      this.#anchor = { within: [], below: [], scrolled };
      return;
    }
    const at = (element: Element): Held => ({
      element,
      top: element.getBoundingClientRect().top - view.top - off,
    });
    const within = [at(part)];
    for (let child = part.firstElementChild; child; ) {
      if (isStill(child) && child.getBoundingClientRect().bottom > view.top) {
        within.unshift(at(child));
        child = child.firstElementChild;
      } else {
        child = child.nextElementSibling;
      }
    }
    const below: Held[] = [];
    for (const next of parts.slice(low + 1)) {
      const held = at(next);
      if (held.top >= view.height) break;
      below.push(held);
    }
    this.#anchor = { within, below, scrolled };
  }

  /** What is left of what was read, and where it is to be. */
  #held(): Held | null {
    if (!this.#anchor) return null;
    const { within, below } = this.#anchor;
    const reaches = ({ element, top }: Held) =>
      element.isConnected && top + element.getBoundingClientRect().height > 0;
    const held = within.find(reaches) ?? below.find(({ element }) => element.isConnected);
    if (held) return held;
    // Nothing read is left but the part it was in, shrunk as a thought folds.
    const part = within.at(-1);
    return part?.element.isConnected ? { element: part.element, top: 0 } : null;
  }

  /**
   * Puts what is read back where it was, `by` further as the reader scrolled.
   * Returns how far off it is left, half a pixel at most, for the next time to make up for: dropped, it would add up.
   */
  #hold(by: number): number {
    const held = this.#held();
    const off = () =>
      held
        ? held.element.getBoundingClientRect().top -
          this.#scroller.getBoundingClientRect().top -
          (held.top - by)
        : 0;
    const moved = off();
    const to = Math.max(0, this.#scrolled() + moved);
    // Room to scroll down by is left below, so that a reader there can go back to the end.
    const needed = this.#following ? 0 : to + this.#scroller.clientHeight + NEAR;
    this.#setFloor(Math.max(needed, this.#contentHeight()));
    if (Math.abs(moved) <= 0.5) return moved;
    // Whole pixels, which every engine scrolls to as told: WebKit would cut the rest off.
    this.#scroller.scrollTop = Math.round(to);
    const left = off();
    return Math.abs(left) < 1 ? left : 0;
  }

  #show(): void {
    this.#jump?.classList.toggle("on", this.#away);
  }

  #onScroll = (): void => this.settle();

  #onClick = (): void => {
    this.#clicked = performance.now();
  };

  /** Marks where output came in since the view was last measured, if any did. */
  #mark(grew: boolean): void {
    const last = this.#lastPart();
    const after = this.#last?.isConnected ? this.#last.nextElementSibling : null;
    // The last part gone, one before it may be the last now, and nothing came.
    const added = last !== this.#last && (after !== null || grew);
    if (last !== this.#last && !added) return;
    const came = added ? (after instanceof HTMLElement ? after : last) : last;
    if (!came || (!added && came.getBoundingClientRect().height <= this.#lastHeight + ROUNDING)) {
      return;
    }
    if (!this.#away) {
      this.#away = true;
      this.#from = null;
      // The line goes, its room stays: what is read below it would move.
      for (const p of this.#inner.querySelectorAll("[data-new-from]")) {
        p.removeAttribute("data-new-from");
        p.setAttribute("data-new-before", "");
      }
      this.#show();
    }
    // A part in view already is not pushed down for a line above it: the next to come gets it.
    const view = this.#scroller.getBoundingClientRect();
    if (!this.#from && (added || came.getBoundingClientRect().top >= view.bottom)) {
      this.#from = came;
    }
    this.#from?.setAttribute("data-new-from", "");
  }

  /** Keeps the view where it belongs after the reader scrolled it `by`, and whatever else changed. */
  #place(by: number): void {
    const { clientHeight } = this.#scroller;
    if (clientHeight === 0) {
      this.#hidden = true;
      return;
    }
    this.#hidden = false;
    const height = this.#contentHeight();
    const changed = Math.abs(height - this.#height) >= 1 || clientHeight !== this.#client;
    const followed = this.#following;
    this.#follow(by, height);
    const arrived = this.#following && !followed;

    let off = 0;
    if (performance.now() - this.#clicked < CLICK_GRACE && changed) {
      // Opened by a click: left where it was opened to be read, though that leaves the end.
      off = this.#hold(by);
      this.#following &&= this.#atEnd(height);
    } else if (this.#following) {
      const pushed = Math.abs(this.#scrolled() - this.#at) > ROUNDING;
      if (changed || pushed) this.#toBottom();
      else if (arrived) this.#setFloor(height);
    } else {
      this.#mark(height > this.#height + ROUNDING);
      off = this.#hold(by);
    }
    this.#remember(off);
  }

  /** Takes the reader to follow the end, or to have left it, by how they scrolled. */
  #follow(by: number, height: number): void {
    if (by === 0) return;
    const now = this.#scrolled();
    if (Math.abs(now - this.#at) <= ROUNDING) return;
    if (now < this.#at) this.#following = false;
    else if (this.#atEnd(height)) this.#following = true;
    this.#at = now;
    if (this.#following) this.#seen();
  }

  /**
   * Back at the end, what came in has been seen; the mark stays until the
   * view next leaves, so what came in stays told apart.
   */
  #seen(): void {
    if (!this.#away) return;
    this.#away = false;
    this.#show();
  }

  #atEnd(height: number): boolean {
    return this.#scroller.scrollTop + this.#scroller.clientHeight >= height - NEAR;
  }

  #setFloor(height: number): void {
    this.#floor.style.minHeight = `${height - this.#padding()}px`;
  }

  #toBottom(): void {
    this.#setFloor(this.#contentHeight());
    this.#scroller.scrollTop = this.#scroller.scrollHeight;
    for (const p of this.#inner.querySelectorAll("[data-new-before]")) {
      p.removeAttribute("data-new-before");
    }
  }

  #remember(off = 0): void {
    this.#height = this.#contentHeight();
    this.#client = this.#scroller.clientHeight;
    this.#last = this.#lastPart();
    this.#lastHeight = this.#last?.getBoundingClientRect().height ?? 0;
    const scrolled = this.#scrolled();
    // Less than a pixel is left to add up: a slow scroll moves no further at once.
    if (Math.abs(scrolled - this.#at) > ROUNDING) this.#at = scrolled;
    this.#keep(off);
  }
}
