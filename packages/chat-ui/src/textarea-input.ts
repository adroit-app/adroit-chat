import {
  isPlainClick,
  type MarkRange,
  PromptChangeEvent,
  type PromptEditable,
  type PromptInput,
  PromptOpenEvent,
  type PromptState,
} from "./prompt-input.ts";

/** `text` cut at `ranges`: the runs between them, and each range in order as a token. */
export function segments(
  text: string,
  ranges: readonly MarkRange[],
): Array<{ text: string; token: boolean; opens?: string }> {
  const parts: Array<{ text: string; token: boolean; opens?: string }> = [];
  let at = 0;
  for (const { from, to, opens } of ranges) {
    if (from < at || to > text.length || from >= to) continue;
    parts.push({ text: text.slice(at, from), token: false });
    parts.push({ text: text.slice(from, to), token: true, ...(opens !== undefined && { opens }) });
    at = to;
  }
  parts.push({ text: text.slice(at), token: false });
  return parts;
}

/** The caret of a text field: the end its selection was extended to. */
export function caretOf(area: {
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: string | null;
}): number {
  return area.selectionDirection === "backward" ? area.selectionStart : area.selectionEnd;
}

/** The anchor of a text field: the end of its selection the caret is not at. */
export function anchorOf(area: {
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: string | null;
}): number {
  return area.selectionDirection === "backward" ? area.selectionEnd : area.selectionStart;
}

/**
 * Whether `after` is `before` with text only written at its end, and so
 * wraps in as many lines or more. Text written elsewhere can wrap in fewer:
 * a space cuts a word too long for its line. An empty draft is as tall as its
 * placeholder, which may be taller than the text that takes its place.
 */
export function extendsDraft(before: string, after: string): boolean {
  return before !== "" && after.startsWith(before);
}

/** Which sides of a scrolled box more of its content lies beyond. */
export function overflowEdges(box: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}): { above: boolean; below: boolean } {
  // Scrolled to the end, the top is often a fraction short of the height left.
  return {
    above: box.scrollTop >= 1,
    below: box.scrollHeight - box.clientHeight - box.scrollTop >= 1,
  };
}

/**
 * The Chat's built-in input: a text area that grows with its text up to a
 * height, the tokens drawn under its text and the hint after it, each laid
 * out again in its metrics. It is drawn in the Chat's shadow root, whose
 * styles lay it out.
 */
export class TextareaPromptInput extends EventTarget implements PromptInput {
  readonly element: HTMLDivElement;
  readonly #area: HTMLTextAreaElement;
  readonly field: HTMLTextAreaElement;
  readonly #tokens: HTMLDivElement;
  readonly #ghost: HTMLDivElement;
  readonly #typed: HTMLSpanElement;
  readonly #hint: HTMLSpanElement;
  #ranges: readonly MarkRange[] = [];
  /** The tokens drawn that open something, by what each opens. */
  #links = new Map<HTMLElement, string>();
  #hintText: string | null = null;
  #told: { text: string; caret: number; anchor: number } = { text: "", caret: 0, anchor: 0 };
  #width = -1;
  /** The text the field's height was last taken for at its present width. */
  #sized = "";

  constructor() {
    super();
    this.element = document.createElement("div");
    this.element.className = "draft";
    this.#tokens = document.createElement("div");
    this.#tokens.className = "tokens";
    this.#tokens.setAttribute("aria-hidden", "true");
    this.#tokens.hidden = true;
    this.#area = document.createElement("textarea");
    this.#area.rows = 1;
    this.field = this.#area;
    this.#ghost = document.createElement("div");
    this.#ghost.className = "ghost";
    this.#ghost.setAttribute("aria-hidden", "true");
    this.#typed = document.createElement("span");
    this.#typed.className = "typed";
    this.#hint = document.createElement("span");
    this.#hint.className = "hint";
    this.#ghost.append(this.#typed, this.#hint);
    this.element.append(this.#tokens, this.#area);

    this.#area.addEventListener("input", () => {
      this.#redraw();
      this.#tell(true);
    });
    this.#area.addEventListener("click", (event) => {
      this.#tell(true);
      const link = this.#linkAt(event);
      const selects = this.#area.selectionStart !== this.#area.selectionEnd;
      if (link && !selects && isPlainClick(event)) {
        this.dispatchEvent(new PromptOpenEvent(link.textContent ?? ""));
      }
    });
    this.#area.addEventListener("pointermove", (event) => this.#point(this.#linkAt(event)));
    this.#area.addEventListener("pointerleave", () => this.#point(null));
    this.#area.addEventListener("keyup", () => this.#tell(false));
    this.#area.addEventListener("select", () => this.#tell(false));
    this.#area.addEventListener("scroll", () => {
      this.#tokens.scrollTop = this.#area.scrollTop;
      this.#edges();
    });
    // Wrapping changes with the width, and the height with it; the first layout sizes it too.
    new ResizeObserver(() => {
      const width = this.#area.clientWidth;
      if (width === this.#width) return;
      this.#width = width;
      this.#sized = "";
      this.#size();
    }).observe(this.#area);
  }

  get state(): PromptState {
    return {
      text: this.#area.value,
      caret: caretOf(this.#area),
      anchor: anchorOf(this.#area),
      inserting: true,
    };
  }

  set(text: string, caret: number = text.length): void {
    this.#area.value = text;
    this.#area.setSelectionRange(caret, caret);
    this.#told = { text, caret, anchor: caret };
    this.#redraw();
  }

  replace(from: number, to: number, text: string): void {
    this.#area.setRangeText(text, from, to, "end");
    this.#told = this.state;
    this.#redraw();
  }

  marks(ranges: readonly MarkRange[]): void {
    this.#ranges = ranges;
    this.#drawTokens();
  }

  hint(text: string | null): void {
    this.#hintText = text;
    this.#drawHint();
  }

  placeholder(text: string): void {
    this.#area.placeholder = text;
  }

  editable(state: PromptEditable): void {
    this.#area.disabled = state === "disabled";
    this.#area.readOnly = state === "readonly";
  }

  focus(): void {
    this.#area.focus();
  }

  /** Dispatches `prompt-change` when the text or the selection moved since last told, or `always`. */
  #tell(always: boolean): void {
    const state = this.state;
    const told = this.#told;
    const same =
      state.text === told.text && state.caret === told.caret && state.anchor === told.anchor;
    if (!always && same) return;
    this.#told = state;
    this.dispatchEvent(new PromptChangeEvent(state));
  }

  // Drawn first, sized last: measuring lays the page out, and what is drawn
  // after it would have it laid out again.
  #redraw(): void {
    this.#drawTokens();
    this.#drawHint();
    this.#size();
  }

  #size(): void {
    const area = this.#area;
    // Detached, it has no height to take, and the first layout sizes it.
    if (!area.isConnected) {
      this.#sized = "";
      return;
    }
    const text = area.value;
    const grew = extendsDraft(this.#sized, text);
    this.#sized = text;
    // The field is let go to its least height only where its text may take
    // less than before: each key would otherwise lay the whole Chat out twice.
    // What it is in stays as high meanwhile: the transcript above, higher for
    // that moment, would be scrolled back from its end by the browser.
    if (!grew) {
      this.element.style.height = `${this.element.getBoundingClientRect().height}px`;
      area.style.height = "auto";
    }
    if (!grew || area.scrollHeight > area.clientHeight) {
      area.style.height = `${area.scrollHeight}px`;
      // Only text taller than the field may be, at its cap, scrolls.
      area.style.overflowY = area.scrollHeight > area.clientHeight ? "auto" : "";
    }
    if (!grew) this.element.style.height = "";
    if (!this.#tokens.hidden) this.#tokens.scrollTop = area.scrollTop;
    this.#edges();
  }

  /** Marks a draft past its cap as long, and the sides more of it lies beyond. */
  #edges(): void {
    const area = this.#area;
    const { above, below } = overflowEdges(area);
    this.element.classList.toggle("long", above || below);
    this.element.classList.toggle("above", above);
    this.element.classList.toggle("below", below);
  }

  /** The link drawn under the pointer: the text area lies over it and takes the event. */
  #linkAt({ clientX: x, clientY: y }: MouseEvent): HTMLElement | null {
    for (const link of this.#links.keys()) {
      for (const box of link.getClientRects()) {
        if (box.left <= x && x < box.right && box.top <= y && y < box.bottom) return link;
      }
    }
    return null;
  }

  #point(link: HTMLElement | null): void {
    this.#area.style.cursor = link ? "pointer" : "";
    const opens = link && this.#links.get(link);
    if (opens) this.#area.title = `Open ${opens}`;
    else this.#area.removeAttribute("title");
  }

  #drawTokens(): void {
    const parts = segments(this.#area.value, this.#ranges);
    const none = !parts.some((p) => p.token);
    // With no token there is nothing to lay out again under the text.
    if (none && this.#tokens.hidden) return;
    this.#tokens.hidden = none;
    this.#links.clear();
    this.#tokens.replaceChildren(
      ...parts.map(({ text, token, opens }) => {
        if (!token) return text;
        const span = document.createElement("span");
        span.className = opens === undefined ? "token" : "token opens";
        if (opens !== undefined) this.#links.set(span, opens);
        span.textContent = text;
        return span;
      }),
    );
  }

  #drawHint(): void {
    if (this.#hintText === null) {
      this.#ghost.remove();
      return;
    }
    if (this.#ghost.parentNode !== this.element) this.element.append(this.#ghost);
    this.#typed.textContent = this.#area.value;
    this.#hint.textContent = this.#hintText;
  }
}
