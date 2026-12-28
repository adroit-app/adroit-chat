/**
 * How long a scroll let go of goes without moving before it has settled, in
 * milliseconds: momentum about to end takes some 80 to move its last pixels.
 */
const QUIET = 200;

/**
 * Tells while `scroller` is scrolled by touch: from the finger put down until
 * the momentum it left has run out. The browser moves the view by itself then,
 * and on iOS it goes on from its own position, undoing a `scrollTop` written
 * meanwhile.
 */
export class TouchScroll {
  readonly #scroller: EventTarget;
  readonly #settled: () => void;
  readonly #frame: (run: () => void) => void;
  readonly #listening = new AbortController();
  /** The fingers on it. */
  readonly #down = new Set<number>();
  #moving = false;
  #quiet: ReturnType<typeof setTimeout> | undefined;
  /** How many scrolls and touches were told, to tell whether any came since. */
  #told = 0;

  /** `settled` is called each time a scroll by touch has come to rest. */
  constructor(
    scroller: EventTarget,
    settled: () => void,
    frame: (run: () => void) => void = (run) => requestAnimationFrame(run),
  ) {
    this.#scroller = scroller;
    this.#settled = settled;
    this.#frame = frame;
    const options = { passive: true, signal: this.#listening.signal };
    scroller.addEventListener("touchstart", this.#onStart, options);
    scroller.addEventListener("scroll", this.#onScroll, options);
  }

  /** Whether a finger is on the view, or its momentum still moves it. */
  get moving(): boolean {
    return this.#moving;
  }

  dispose(): void {
    this.#listening.abort();
    clearTimeout(this.#quiet);
    this.#moving = false;
  }

  #onStart = (event: Event): void => {
    const { touches, changedTouches } = event as TouchEvent;
    // A finger whose end was never told is no longer on the page.
    const on = new Set(Array.from(touches, (touch) => touch.identifier));
    for (const id of this.#down) if (!on.has(id)) this.#down.delete(id);
    for (const touch of Array.from(changedTouches)) this.#down.add(touch.identifier);
    this.#moving = true;
    this.#told++;
    clearTimeout(this.#quiet);
    // On what was touched, not the scroller: a row redrawn under the finger is
    // out of the page, and the end of its touch no longer bubbles from it.
    const touched = event.composedPath()[0] ?? this.#scroller;
    const options = { passive: true, signal: this.#listening.signal };
    touched.addEventListener("touchend", this.#onEnd, options);
    touched.addEventListener("touchcancel", this.#onEnd, options);
  };

  #onEnd = (event: Event): void => {
    for (const touch of Array.from((event as TouchEvent).changedTouches)) {
      this.#down.delete(touch.identifier);
    }
    if (this.#moving && this.#down.size === 0) this.#waitForQuiet();
  };

  #onScroll = (): void => {
    this.#told++;
    if (this.#moving && this.#down.size === 0) this.#waitForQuiet();
  };

  #waitForQuiet(): void {
    clearTimeout(this.#quiet);
    this.#quiet = setTimeout(() => {
      // Scrolls are told just before a frame: one held up by a busy page is
      // told before this one runs, and waits anew.
      const told = this.#told;
      this.#frame(() => {
        if (told !== this.#told || !this.#moving || this.#listening.signal.aborted) return;
        this.#moving = false;
        this.#settled();
      });
    }, QUIET);
  }
}
