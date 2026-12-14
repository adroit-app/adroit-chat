import type { CSSResultOrNative } from "lit";
import {
  type MarkRange,
  PromptChangeEvent,
  type PromptEditable,
  type PromptInput,
  type PromptState,
} from "../prompt-input.ts";
import { NeovimEditor } from "./editor.ts";
import { type NeovimFrame, type NeovimStyle, segments, typed } from "./frame.ts";
import { keyNotation, typedKeys } from "./keys.ts";
import type { NeovimBackground, NeovimLink } from "./protocol.ts";
import { neovimStyles } from "./styles.ts";

/** The most bytes of keys sent at once; longer text is pasted. */
const KEYS_AT_ONCE = 4096;

/** Columns given before the input is laid out, until it is. */
const UNMEASURED_COLUMNS = 80;

export interface NeovimPromptOptions {
  background?: NeovimBackground;
  /** Lines the input grows to before Neovim scrolls; 12 unless given. */
  rows?: number;
}

/** A prompt input whose text is edited in Neovim, which the host runs beside the page. */
export interface NeovimPrompt extends PromptInput {
  /** Closes Neovim, answering the text it held. */
  close(): Promise<string>;
  /** Tells Neovim whether the page is drawn light or dark. */
  background(background: NeovimBackground): void;
}

let made = 0;

/** A name no other editor of any page has, since every page hears every editor's notices. */
function editorName(): string {
  made += 1;
  const page =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `prompt-${page}-${made}`;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...children);
  return made;
}

/**
 * Opens Neovim through `link` and gives the input that draws it. It
 * resolves once Neovim is open, and fails, leaving nothing behind, when it
 * cannot be.
 */
export async function neovimPrompt(
  link: NeovimLink,
  options: NeovimPromptOptions = {},
): Promise<NeovimPrompt> {
  const input = new NeovimPromptInput(link, options);
  await input.open();
  return input;
}

class NeovimPromptInput extends EventTarget implements NeovimPrompt {
  readonly element: HTMLDivElement;
  /** Takes the keys, and what an input method composes, at the cursor, where that shows. */
  readonly field: HTMLTextAreaElement;
  readonly styles: readonly CSSResultOrNative[] = [neovimStyles];
  readonly #editor: NeovimEditor;
  readonly #options: NeovimPromptOptions;
  readonly #rows: number;
  readonly #lines = element("div", "neovim-lines");
  readonly #placeholder = element("div", "neovim-placeholder");
  readonly #below = element("div", "neovim-below");
  readonly #popup = element("ul", "neovim-popup");
  readonly #probe = element("span", "neovim-probe", "0".repeat(10));
  #columns = UNMEASURED_COLUMNS;
  #resizing: ResizeObserver | null = null;
  #editable: PromptEditable = "editable";

  constructor(link: NeovimLink, options: NeovimPromptOptions) {
    super();
    this.#options = options;
    this.#rows = options.rows ?? 12;
    this.#editor = new NeovimEditor(link, editorName(), {
      changed: (state) => {
        this.#drawPlaceholder();
        this.dispatchEvent(new PromptChangeEvent(state));
      },
      draw: (frame) => this.#draw(frame),
      closed: () => {
        this.#resizing?.disconnect();
        this.dispatchEvent(new Event("prompt-closed"));
      },
    });
    this.field = document.createElement("textarea");
    this.field.className = "neovim-input";
    this.field.rows = 1;
    this.field.autocapitalize = "off";
    this.field.spellcheck = false;
    this.field.setAttribute("aria-label", "Prompt, edited in Neovim");
    this.#popup.hidden = true;
    this.#below.hidden = true;
    this.element = element(
      "div",
      "neovim",
      this.#lines,
      this.#placeholder,
      this.#popup,
      this.#below,
      this.field,
      this.#probe,
    );
    this.element.style.setProperty("--neovim-rows", String(this.#rows));
    this.element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      this.focus();
    });
    this.field.addEventListener("keydown", (event) => {
      // A key the Chat acted on is not the text's.
      if (event.isComposing || event.defaultPrevented) return;
      const keys = keyNotation(event);
      if (keys === undefined) return;
      event.preventDefault();
      this.#editor.keys(keys);
    });
    // Typed text is taken as it is typed, not read back from the field, which an
    // input method, or a test's typing, may still hold more of.
    this.field.addEventListener("beforeinput", (event) => {
      if (event.isComposing || event.inputType !== "insertText" || !event.data) return;
      event.preventDefault();
      this.#send(event.data);
    });
    this.field.addEventListener("input", (event) => {
      if (!(event instanceof InputEvent && event.isComposing)) this.#flush();
    });
    this.field.addEventListener("compositionstart", () => this.field.classList.add("composing"));
    this.field.addEventListener("compositionend", () => {
      this.field.classList.remove("composing");
      this.#flush();
    });
    this.field.addEventListener("paste", (event) => {
      // The Chat took the images in it.
      if (event.defaultPrevented) return;
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text) this.#editor.paste(text);
    });
  }

  get state(): PromptState {
    return this.#editor.state;
  }

  async open(): Promise<void> {
    await this.#editor.open({
      text: "",
      columns: this.#columns,
      rows: this.#rows,
      ...(this.#options.background ? { background: this.#options.background } : {}),
    });
    // Laid out only once the Chat draws it, after it opened.
    this.#resizing = new ResizeObserver(() => {
      // Every cell is drawn this wide, so the lines hold the columns Neovim is told.
      this.element.style.setProperty("--neovim-cell", `${this.#cell()}px`);
      const columns = this.#fit();
      if (columns === null || columns === this.#columns) return;
      this.#columns = columns;
      this.#editor.resize(columns, this.#rows);
    });
    this.#resizing.observe(this.element);
    // The font, and with it the cell, can change while the input keeps its size.
    this.#resizing.observe(this.#probe);
  }

  set(text: string, caret?: number): void {
    this.#editor.set(text, caret);
    this.#drawPlaceholder();
  }

  replace(from: number, to: number, text: string): void {
    this.#editor.replace(from, to, text);
    this.#drawPlaceholder();
  }

  marks(ranges: readonly MarkRange[]): void {
    this.#editor.marks(ranges);
  }

  hint(text: string | null): void {
    this.#editor.hint(text);
  }

  placeholder(text: string): void {
    this.#placeholder.textContent = text;
    this.#drawPlaceholder();
  }

  editable(state: PromptEditable): void {
    this.#editable = state;
    this.#editor.writable = state === "editable";
    this.element.dataset.editable = state;
    this.field.readOnly = state !== "editable";
  }

  focus(): void {
    this.field.focus({ preventScroll: true });
  }

  background(background: NeovimBackground): void {
    this.#editor.background(background);
  }

  close(): Promise<string> {
    this.#resizing?.disconnect();
    return this.#editor.close();
  }

  #draw(frame: NeovimFrame): void {
    this.element.dataset.mode = frame.mode;
    this.#lines.replaceChildren(
      ...frame.lines.map((line, at) =>
        element(
          "div",
          "neovim-line",
          ...segments(line, frame.cursor?.line === at ? frame.cursor.column : undefined).map(
            (segment) => {
              const span = element("span", segment.cursor ? "neovim-cursor" : "", segment.text);
              span.style.setProperty("--cells", String(segment.cells));
              if (segment.wide) span.classList.add("neovim-wide");
              paint(span, segment.style);
              return span;
            },
          ),
        ),
      ),
    );
    this.#drawPopup(frame);
    const below = frame.cmdline
      ? typed(frame.cmdline.text, frame.cmdline.cursor)
      : frame.message
        ? [{ text: frame.message }]
        : [];
    this.#below.hidden = below.length === 0;
    this.#below.replaceChildren(
      ...below.map((segment) =>
        element("span", "cursor" in segment && segment.cursor ? "neovim-cursor" : "", segment.text),
      ),
    );
    this.#drawPlaceholder();
    this.#follow();
  }

  #drawPopup(frame: NeovimFrame): void {
    const popup = frame.popup;
    this.#popup.hidden = popup === null || popup.items.length === 0;
    if (!popup) return;
    // The composer sits at the foot of the Chat, so the menu opens above the line.
    this.#popup.style.left = `${popup.column * this.#cell()}px`;
    this.#popup.style.bottom = `calc(100% - ${popup.line} * var(--neovim-line))`;
    this.#popup.replaceChildren(
      ...popup.items.map((item, at) =>
        element(
          "li",
          at === popup.selected ? "neovim-choice selected" : "neovim-choice",
          element("span", "word", item.word),
          element("span", "kind", item.kind),
          element("span", "menu", item.menu),
        ),
      ),
    );
  }

  #drawPlaceholder(): void {
    this.#placeholder.hidden =
      this.#editor.state.text !== "" || this.#placeholder.textContent === "";
  }

  /** Puts the field where the cursor is, for an input method to show there. */
  #follow(): void {
    const cursor = this.#lines.querySelector<HTMLElement>(".neovim-cursor");
    if (!cursor) return;
    this.field.style.left = `${cursor.offsetLeft}px`;
    this.field.style.top = `${cursor.offsetTop}px`;
  }

  #flush(): void {
    const text = this.field.value;
    this.field.value = "";
    this.#send(text);
  }

  #send(text: string): void {
    if (!text || this.#editable !== "editable") return;
    const keys = typedKeys(text);
    if (new TextEncoder().encode(keys).length > KEYS_AT_ONCE) this.#editor.paste(text);
    else this.#editor.keys(keys);
  }

  #cell(): number {
    return this.#probe.getBoundingClientRect().width / 10 || 8;
  }

  /** The columns the lines' width holds, or null before it is laid out. */
  #fit(): number | null {
    const width = this.#lines.clientWidth;
    if (width === 0) return null;
    return Math.max(20, Math.floor(width / this.#cell()));
  }
}

function paint(span: HTMLElement, style: NeovimStyle | undefined): void {
  if (!style) return;
  const fg = style.reverse ? (style.bg ?? "var(--raised)") : style.fg;
  const bg = style.reverse ? (style.fg ?? "var(--text)") : style.bg;
  if (fg) span.style.color = fg;
  if (bg) span.style.backgroundColor = bg;
  if (style.bold) span.style.fontWeight = "bold";
  if (style.italic) span.style.fontStyle = "italic";
  const lines = [
    style.underline || style.undercurl ? "underline" : "",
    style.strikethrough ? "line-through" : "",
  ].filter(Boolean);
  if (lines.length > 0) {
    span.style.textDecorationLine = lines.join(" ");
    if (style.undercurl) span.style.textDecorationStyle = "wavy";
    if (style.sp) span.style.textDecorationColor = style.sp;
  }
}
