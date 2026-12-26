import { css, type ReactiveController, type ReactiveElement } from "lit";

/** How long a scrollbar stays in sight once what it scrolls stops moving, in milliseconds. */
const SHOWN_FOR = 800;

/** How long after a wheel, a touch or a key what still moves is moved by it, in milliseconds. */
const MOVED_FOR = 500;

/**
 * Every scrollbar as one: slim, with no groove, in the text's own colour so it
 * never reads as a state, and out of sight but while the reader scrolls what
 * it belongs to. `revealScrollbars` says when.
 */
export const scrollbarStyles = css`
  /*
   * Not the standard properties wherever they are known: in an app linked
   * against an SDK before macOS 26, WebKit takes scrollbar-color, and says it
   * supports it, but draws the system's own bar. Either property set would
   * also have it ignore ::-webkit-scrollbar.
   */
  @supports not selector(::-webkit-scrollbar) {
    * {
      scrollbar-width: thin;
      scrollbar-color: transparent transparent;
    }
    [data-scrolling] {
      scrollbar-color: color-mix(in srgb, var(--text) 30%, transparent) transparent;
    }
  }
  @supports selector(::-webkit-scrollbar) {
    /*
     * Draws nothing: WebKit paints a changed ::-webkit-scrollbar only once
     * the scroller's own style changes too.
     */
    [data-scrolling] {
      column-rule-color: transparent;
    }
    ::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }
    ::-webkit-scrollbar-track,
    ::-webkit-scrollbar-corner,
    ::-webkit-scrollbar-thumb {
      background: transparent;
    }
    [data-scrolling]::-webkit-scrollbar-thumb {
      background: color-mix(in srgb, var(--text) 30%, transparent);
      border-radius: 4px;
    }
  }
`;

/**
 * Marks what the reader scrolls within `root` with `data-scrolling` while it
 * moves and a moment after, for `scrollbarStyles` to show its scrollbar. What
 * scrolls by itself, as a transcript following its newest output, is not
 * marked. Returns what ends it.
 */
export function revealScrollbars(root: Document | ShadowRoot): () => void {
  const listening = new AbortController();
  const shown = new Map<Element, ReturnType<typeof setTimeout>>();
  let used: { path: readonly EventTarget[]; until: number } | null = null;
  const use = (event: Event) => {
    // A scrollbar being dragged tells of nothing but its press.
    const until = event.type === "pointerdown" ? Infinity : performance.now() + MOVED_FOR;
    used = { path: event.composedPath(), until };
  };
  const options = { capture: true, passive: true, signal: listening.signal };
  for (const type of ["wheel", "touchmove", "keydown", "pointerdown"])
    root.addEventListener(type, use, options);
  // Pressed and let go, a pointer scrolls no more.
  for (const type of ["pointerup", "pointercancel"])
    root.addEventListener(
      type,
      () => {
        if (used) used.until = Math.min(used.until, performance.now() + MOVED_FOR);
      },
      options,
    );
  const hide = (element: Element) => {
    shown.delete(element);
    element.removeAttribute("data-scrolling");
  };
  root.addEventListener(
    "scroll",
    (event) => {
      const element =
        event.target instanceof Document ? event.target.documentElement : event.target;
      if (!(element instanceof Element)) return;
      const now = performance.now();
      if (!used || now > used.until || !used.path.includes(element)) return;
      // A wheel's momentum may go on scrolling after its last event.
      used.until = Math.max(used.until, now + MOVED_FOR);
      const timer = shown.get(element);
      if (timer === undefined) element.setAttribute("data-scrolling", "");
      else clearTimeout(timer);
      shown.set(
        element,
        setTimeout(() => hide(element), SHOWN_FOR),
      );
    },
    options,
  );
  return () => {
    listening.abort();
    for (const [element, timer] of shown) {
      clearTimeout(timer);
      hide(element);
    }
  };
}

/** `revealScrollbars` for what a component draws, as long as it is in the page. */
export class RevealedScrollbars implements ReactiveController {
  readonly #host: ReactiveElement;
  #end: (() => void) | null = null;

  constructor(host: ReactiveElement) {
    this.#host = host;
    host.addController(this);
  }

  hostConnected(): void {
    const root = this.#host.renderRoot;
    if (root instanceof ShadowRoot) this.#end ??= revealScrollbars(root);
  }

  hostDisconnected(): void {
    this.#end?.();
    this.#end = null;
  }
}
