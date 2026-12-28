import { readOn, type ScrollAmount, scrollStep } from "./follow.ts";
import { TranscriptCursor } from "./transcript-cursor.ts";
import { findIn } from "./transcript-find.ts";
import type { TranscriptAction } from "./transcript-keys.ts";

/** How many lines a key reads on through an item longer than what the view shows of it. */
const READ_LINES = 4;

/** What the navigator asks of the Chat it moves through. */
export interface NavigatorHost {
  /** The element that scrolls the transcript. */
  scroller(): HTMLElement | null;
  /**
   * Puts what is read back in its place, where rows drawn above it moved it
   * and the view has yet to be made up for them.
   */
  settle(): void;
  /** The text copying `item` takes, or null to take what it shows. */
  copiedText(item: HTMLElement): string | null;
  copy(text: string): Promise<void>;
  focusInput(): void;
  /** Goes to the newest output, where the transcript follows what comes in. */
  toEnd(): void;
  /** Draws every row of the conversation, not only those at its end; resolves once they are. */
  drawAll(): Promise<void>;
  /** Goes to the start of the conversation, every row drawn; resolves once it is there. */
  toStart(): Promise<void>;
  /** Opens the field a search is typed in. */
  openSearch(direction: 1 | -1): void;
  /** What the Chat shows of the navigator changed: the search, or the selection. */
  changed(): void;
}

/** The names of the highlights a search draws its matches with. */
export interface SearchHighlights {
  all: string;
  current: string;
}

/** What a search found: how many matches, and which is current, from 1. */
export interface SearchState {
  query: string;
  matches: number;
  current: number;
}

/**
 * Moves a cursor over the items the transcript draws, as Vim moves over
 * lines: it scrolls them into view, folds and opens them, finds text in
 * them and copies them. Items are the transcript's top-level parts; the
 * cursor keeps to the element it is on as the transcript is drawn again.
 */
export class TranscriptNavigator {
  readonly #host: NavigatorHost;
  readonly #highlights: SearchHighlights;
  readonly #cursor = new TranscriptCursor();
  #on: HTMLElement | null = null;
  #anchor: HTMLElement | null = null;
  #matches: Range[] = [];
  #match = -1;
  #query = "";
  #direction: 1 | -1 = 1;
  #watcher: MutationObserver | null = null;
  #refinding: number | null = null;

  constructor(host: NavigatorHost, highlights: SearchHighlights) {
    this.#host = host;
    this.#highlights = highlights;
  }

  /** A selection of whole items is going on. */
  get selecting(): boolean {
    return this.#cursor.selecting;
  }

  /** The item the cursor is on, if any. */
  get item(): HTMLElement | null {
    return this.#on?.isConnected ? this.#on : null;
  }

  /** The search going on, if any. */
  get found(): SearchState | null {
    if (this.#query === "") return null;
    return { query: this.#query, matches: this.#matches.length, current: this.#match + 1 };
  }

  /** Does what a key of the transcript's keymap does. */
  act(action: TranscriptAction): void {
    switch (action.type) {
      case "move":
        this.move(action.by);
        return;
      case "first":
        void this.first();
        return;
      case "last":
        this.last();
        return;
      case "scroll":
        this.scroll(action.amount, action.direction);
        return;
      case "place":
        this.place(action.at);
        return;
      case "prompt":
        void this.prompt(action.direction);
        return;
      case "search":
        this.#direction = action.direction;
        this.#host.openSearch(action.direction);
        return;
      case "next":
        this.next(action.direction);
        return;
      case "open":
        this.open();
        return;
      case "fold":
        this.fold();
        return;
      case "toggle":
        this.toggle();
        return;
      case "openAll":
        this.openAll();
        return;
      case "foldAll":
        this.foldAll();
        return;
      case "yank":
        void this.yank();
        return;
      case "select":
        this.select();
        return;
      case "input":
        this.#host.focusInput();
        return;
      case "leave":
        this.leave();
        return;
    }
  }

  /**
   * Moves the cursor `by` items, down for more than 0. Without a cursor it
   * lands on the first item in view. One item at a time, it reads on through
   * an item longer than the view before it leaves it, unless whole items are
   * being selected.
   */
  move(by: number): void {
    this.#host.settle();
    this.#sync();
    if ((by === 1 || by === -1) && this.#read(by)) return;
    const count = this.#items().length;
    const at = this.#cursor.at;
    if (at === null) this.#cursor.move(by < 0 ? -1 : 1, { count, inView: this.#firstInView() });
    else this.#cursor.to(at + Math.trunc(by), count);
    this.#show("nearest");
  }

  /**
   * Reads on by a step from the item the cursor is on, and on to the next
   * once nothing of it is left that way; false when there is no reading on
   * from there, as from an item out of view.
   */
  #read(direction: 1 | -1): boolean {
    const scroller = this.#host.scroller();
    const at = this.#cursor.at;
    const item = this.#on;
    if (!scroller || at === null || !item || this.#cursor.selecting) return false;
    const view = scroller.getBoundingClientRect();
    if (!inside(item, view)) return false;
    const step = READ_LINES * lineOf(scroller);
    let by = readOn(item.getBoundingClientRect(), view, direction, step);
    if (by === 0) {
      const items = this.#items();
      const next = items[at + direction];
      // Past the last item either way, what the view holds beside the items is shown.
      if (!next) by = direction * step;
      else {
        this.#cursor.to(at + direction, items.length);
        by = readOn(next.getBoundingClientRect(), view, direction, step);
      }
    }
    this.#draw();
    if (by !== 0) scroller.scrollBy({ top: by });
    return true;
  }

  /** Goes to the first row of the conversation, every row drawn for it. */
  async first(): Promise<void> {
    await this.#host.toStart();
    this.#sync();
    this.#cursor.to(0, this.#items().length);
    this.#draw();
  }

  /** Goes to the last item and the end, where the transcript follows what comes in. */
  last(): void {
    this.#sync();
    this.#cursor.to(this.#items().length - 1, this.#items().length);
    this.#draw();
    this.#host.toEnd();
  }

  /**
   * Scrolls by a line, half the view or a page, down for 1 and up for -1.
   * A cursor scrolled out of view goes to the nearest item in it.
   */
  scroll(amount: ScrollAmount, direction: 1 | -1): void {
    const scroller = this.#host.scroller();
    if (!scroller) return;
    this.#host.settle();
    this.#sync();
    const step = scrollStep(amount, scroller.clientHeight, lineOf(scroller));
    scroller.scrollBy({ top: direction * step });
    const item = this.#on;
    if (!item) return;
    const view = scroller.getBoundingClientRect();
    if (inside(item, view)) return;
    const items = this.#items();
    const visible = items.filter((i) => inside(i, view));
    const to = direction > 0 ? visible[0] : visible.at(-1);
    if (to) this.#cursor.to(items.indexOf(to), items.length);
    this.#draw();
  }

  /** Puts the cursor on the item `element` is in or is, and `element` at the top of the view. */
  showElement(element: HTMLElement): void {
    const items = this.#items();
    const at = items.findIndex((item) => item.contains(element));
    if (at < 0) return;
    this.#cursor.unselect();
    this.#cursor.to(at, items.length);
    this.#draw();
    element.scrollIntoView({ block: "start" });
  }

  /** Puts the cursor item at the top, the center or the bottom of the view. */
  place(at: "top" | "center" | "bottom"): void {
    this.#host.settle();
    this.#sync();
    const scroller = this.#host.scroller();
    const item = this.#on;
    if (!scroller || !item) return;
    const view = scroller.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    const offset =
      at === "top"
        ? box.top - view.top
        : at === "bottom"
          ? box.bottom - view.bottom
          : box.top + box.height / 2 - (view.top + view.height / 2);
    scroller.scrollBy({ top: offset });
  }

  /**
   * Goes to the user's next prompt, or for -1 the one before; with none
   * before among the rows drawn, among every row.
   */
  async prompt(direction: 1 | -1): Promise<void> {
    if (this.#toPrompt(direction) || direction > 0) return;
    await this.#host.drawAll();
    this.#toPrompt(direction);
  }

  #toPrompt(direction: 1 | -1): boolean {
    this.#host.settle();
    this.#sync();
    const items = this.#items();
    const from = this.#cursor.at ?? (direction > 0 ? -1 : items.length);
    for (let i = from + direction; i >= 0 && i < items.length; i += direction) {
      if (items[i]?.matches(".message.user")) {
        this.#cursor.to(i, items.length);
        this.#show("start");
        return true;
      }
    }
    return false;
  }

  /** Opens what the cursor item folds, or else shows its first image. */
  open(): void {
    this.#unfold(true);
  }

  fold(): void {
    this.#unfold(false);
  }

  toggle(): void {
    this.#unfold(null);
  }

  openAll(): void {
    for (const item of this.#items()) setOpen(item, true);
  }

  foldAll(): void {
    for (const item of this.#items()) setOpen(item, false);
  }

  /** Starts a selection of whole items at the cursor, or ends the one going on. */
  select(): void {
    this.#sync();
    if (this.#cursor.selecting) this.#cursor.unselect();
    else {
      if (this.#cursor.at === null) {
        this.#cursor.move(1, { count: this.#items().length, inView: this.#firstInView() });
      }
      this.#cursor.select();
    }
    this.#draw();
    this.#host.changed();
  }

  /**
   * Steps back out: ends the selection, or else clears the search, or else
   * takes the cursor away and goes to the end, following what comes in.
   */
  leave(): void {
    this.#sync();
    if (this.#cursor.selecting) {
      this.#cursor.unselect();
      this.#draw();
      this.#host.changed();
    } else if (this.#query !== "") this.clearSearch();
    else {
      this.#cursor.clear();
      this.#draw();
      this.#host.toEnd();
    }
  }

  /**
   * Copies the items selected, or the one the cursor is on, each as its
   * text, and ends the selection. Resolves what was copied.
   */
  async yank(): Promise<string | null> {
    this.#sync();
    const selected = this.#cursor.selected;
    if (!selected) return null;
    const items = this.#items().slice(selected.from, selected.to + 1);
    const text = items
      .map(
        (item) =>
          this.#host.copiedText(item) ?? (item.textContent ?? "").replace(/\s+/g, " ").trim(),
      )
      .filter((t) => t !== "")
      .join("\n\n");
    if (this.#cursor.selecting) {
      this.#cursor.unselect();
      this.#draw();
      this.#host.changed();
    }
    if (text === "") return null;
    await this.#host.copy(text);
    return text;
  }

  /**
   * Finds `query` in the whole conversation, every row drawn for it, case
   * aside unless it has a capital, highlights every match and goes to the
   * first one from the cursor, down for 1 and up for -1. Resolves how many
   * it found.
   */
  async search(query: string, direction: 1 | -1 = this.#direction): Promise<number> {
    if (query !== "") await this.#host.drawAll();
    this.#sync();
    this.#direction = direction;
    this.#query = query;
    this.#matches = query === "" ? [] : this.#rangesOf(query);
    this.#match = -1;
    if (this.#matches.length > 0) this.#go(direction);
    if (query === "") this.#unwatch();
    else this.#watch();
    this.#paint();
    this.#host.changed();
    return this.#matches.length;
  }

  /** Goes to the next match the way the search went, or for -1 the other way, round past either end. */
  next(direction: 1 | -1): void {
    this.#sync();
    this.#go(direction * this.#direction > 0 ? 1 : -1);
    this.#paint();
    this.#host.changed();
  }

  clearSearch(): void {
    this.#unwatch();
    this.#query = "";
    this.#matches = [];
    this.#match = -1;
    this.#paint();
    this.#host.changed();
  }

  /** Marks the cursor and the selection again, on the items drawn now. */
  redraw(): void {
    if (this.#on === null) return;
    this.#sync();
    this.#draw();
  }

  #items(): HTMLElement[] {
    const inner = this.#host.scroller()?.querySelector(".parts-inner");
    if (!inner) return [];
    return [...inner.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && child.matches(".part"),
    );
  }

  /** Puts the cursor back on the elements it was on, which a redraw may have moved. */
  #sync(): void {
    const items = this.#items();
    const at = this.#on ? items.indexOf(this.#on) : -1;
    if (at < 0) {
      this.#cursor.fit(items.length);
      return;
    }
    const anchor = this.#anchor ? items.indexOf(this.#anchor) : -1;
    if (this.#cursor.selecting && anchor >= 0) {
      this.#cursor.unselect();
      this.#cursor.to(anchor, items.length);
      this.#cursor.select();
    }
    this.#cursor.to(at, items.length);
  }

  #draw(): void {
    const items = this.#items();
    const at = this.#cursor.at;
    this.#on = at === null ? null : (items[at] ?? null);
    const selected = this.#cursor.selecting ? this.#cursor.selected : null;
    this.#anchor = selected
      ? (items[at === selected.from ? selected.to : selected.from] ?? null)
      : null;
    items.forEach((item, index) => {
      item.toggleAttribute("data-cursor", index === at);
      item.toggleAttribute(
        "data-selected",
        selected !== null && index >= selected.from && index <= selected.to,
      );
    });
  }

  #show(block: ScrollLogicalPosition): void {
    this.#draw();
    this.#on?.scrollIntoView({ block });
  }

  #firstInView(): number | null {
    const scroller = this.#host.scroller();
    if (!scroller) return null;
    const top = scroller.getBoundingClientRect().top;
    const index = this.#items().findIndex((item) => item.getBoundingClientRect().bottom > top);
    return index >= 0 ? index : null;
  }

  #unfold(open: boolean | null): void {
    this.#sync();
    const item = this.#on;
    if (!item) return;
    if (toggleOf(item)) {
      setOpen(item, open ?? !isOpen(item));
      return;
    }
    if (open === false) return;
    const image = item.querySelector<HTMLElement>("button:has(img), img");
    image?.click();
  }

  /** Each item's shown text, searched as it reads on across the elements that split it. */
  #rangesOf(query: string): Range[] {
    return this.#items().flatMap((item) => {
      // A line break between pieces in different blocks, or parted by a <br>, so no match runs across it.
      const pieces: string[] = [];
      const nodes: Array<Text | null> = [];
      let block: Element | null = null;
      let broken = false;
      const walker = document.createTreeWalker(
        item,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      );
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node instanceof Element) {
          if (!INLINE.has(node.localName)) broken = true;
          continue;
        }
        if (!(node instanceof Text) || !node.parentElement?.checkVisibility()) continue;
        const own = blockOf(node, item);
        if (nodes.length > 0 && (broken || own !== block)) {
          pieces.push("\n");
          nodes.push(null);
        }
        block = own;
        broken = false;
        pieces.push(node.data);
        nodes.push(node);
      }
      return findIn(pieces, query).flatMap(({ from, to }) => {
        const start = nodes[from[0]];
        const end = nodes[to[0]];
        if (!start || !end) return [];
        const range = document.createRange();
        range.setStart(start, from[1]);
        range.setEnd(end, to[1]);
        return [range];
      });
    });
  }

  /**
   * Watches the transcript while a search goes on. What it shows changes
   * as output comes in, and as a part draws itself again after the Chat
   * has drawn: a streamed reply's Markdown, a fold. Watching the text
   * itself, not the Chat's updates, sees every one of them.
   */
  #watch(): void {
    const inner = this.#host.scroller()?.querySelector(".parts-inner");
    if (!inner) return;
    this.#watcher ??= new MutationObserver(() => {
      if (this.#refinding !== null) return;
      this.#refinding = requestAnimationFrame(() => {
        this.#refinding = null;
        this.#refind();
      });
    });
    this.#watcher.observe(inner, {
      childList: true,
      subtree: true,
      characterData: true,
      // What is shown changes with these too: a fold, the view of an SVG.
      attributeFilter: ["class", "open", "hidden", "style", "data-svg-view"],
    });
  }

  #unwatch(): void {
    this.#watcher?.disconnect();
    if (this.#refinding !== null) cancelAnimationFrame(this.#refinding);
    this.#refinding = null;
  }

  /**
   * Finds the search again in what the transcript shows now. The match it
   * was at stays current where it is still found. Drawn anew, its text gone
   * and its range moved out to what held it, the first match in the same
   * item takes its place; with none, no match is current, and the next is
   * gone to from the cursor.
   */
  #refind(): void {
    if (this.#query === "") return;
    const was = this.#matches[this.#match];
    this.#matches = this.#rangesOf(this.#query);
    this.#match = was ? this.#currentFor(was) : -1;
    this.#paint();
    this.#host.changed();
  }

  #currentFor(was: Range): number {
    const same = this.#matches.findIndex(
      (range) =>
        range.startContainer === was.startContainer && range.startOffset === was.startOffset,
    );
    if (same >= 0) return same;
    const item = this.#items().find((i) => i.contains(was.startContainer));
    return item ? this.#matches.findIndex((range) => item.contains(range.startContainer)) : -1;
  }

  /** Goes to the match after the current one, or the first one past the cursor, down for 1 and up for -1. */
  #go(direction: 1 | -1): void {
    const count = this.#matches.length;
    if (count === 0) return;
    if (this.#match < 0) {
      const item = this.#on;
      const after = this.#matches.findIndex(
        (range) =>
          item === null ||
          item.contains(range.startContainer) ||
          (item.compareDocumentPosition(range.startContainer) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
            0,
      );
      const from = after < 0 ? count : after;
      this.#match = direction > 0 ? from % count : (from - 1 + count) % count;
    } else this.#match = (this.#match + direction + count) % count;
    const range = this.#matches[this.#match];
    if (!range) return;
    const items = this.#items();
    const item = items.findIndex((i) => i.contains(range.startContainer));
    if (item >= 0) this.#cursor.to(item, items.length);
    this.#draw();
    const scroller = this.#host.scroller();
    if (!scroller) return;
    const view = scroller.getBoundingClientRect();
    const box = range.getBoundingClientRect();
    if (box.top < view.top || box.bottom > view.bottom) {
      scroller.scrollBy({ top: box.top - (view.top + view.height / 2) });
    }
  }

  #paint(): void {
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const current = this.#matches[this.#match];
    register(
      this.#highlights.all,
      this.#matches.filter((range) => range !== current),
    );
    register(this.#highlights.current, current ? [current] : []);
  }
}

/**
 * Registers the highlight `name` for `ranges`, or none for no ranges. An
 * empty one would draw nothing and still cost: WebKit resolves the style of
 * every highlight registered in the page for each run of text it paints.
 */
function register(name: string, ranges: Range[]): void {
  if (ranges.length > 0) CSS.highlights.set(name, new Highlight(...ranges));
  else CSS.highlights.delete(name);
}

function inside(item: HTMLElement, view: DOMRect): boolean {
  const box = item.getBoundingClientRect();
  return box.bottom > view.top && box.top < view.bottom;
}

/** How high a line of the transcript's text is, in pixels. */
function lineOf(scroller: HTMLElement): number {
  const style = getComputedStyle(scroller);
  return Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
}

/** The control that folds and opens `item`: a tool call's summary, the head of a progress row, a thought or a prompt. */
function toggleOf(item: HTMLElement): HTMLElement | null {
  return item.querySelector<HTMLElement>(
    ":scope > summary, :scope > :is(.thinking-head, .progress-head), :scope > .who > .fold-prompt",
  );
}

function isOpen(item: HTMLElement): boolean {
  if (item instanceof HTMLDetailsElement) return item.open;
  return toggleOf(item)?.getAttribute("aria-expanded") === "true";
}

function setOpen(item: HTMLElement, open: boolean): void {
  if (isOpen(item) !== open) toggleOf(item)?.click();
}

/** The element `text` runs on in: the nearest one around it that is not inline, up to `item`. */
function blockOf(text: Text, item: Element): Element | null {
  let element = text.parentElement;
  while (element && element !== item && INLINE.has(element.localName)) {
    element = element.parentElement;
  }
  return element;
}

/** Elements that run on in the line, so text on either side of one reads as one. */
const INLINE = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "i",
  "ins",
  "kbd",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
]);
