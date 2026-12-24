import type { Library } from "@arto-app/markdown/wasm";
import { LitElement } from "lit";
import { blockKey, kept, type Shown } from "./blocks.ts";
import { draw, render } from "./frontend.ts";
import { type MarkdownHost, type MarkdownPolicy, sameFields } from "./render.ts";

/** The blocks a library draws, each kept whole: a diagram, a formula, code, an SVG image. */
const DRAWN_BLOCKS = "pre, .svg-block, .diagram-drawing";

/**
 * Puts each block of `article` that sets a width of its own, as raw HTML may,
 * in a box that scrolls it. A width limit on the block would squeeze its
 * layout instead.
 */
function boxWideHtml(article: HTMLElement): void {
  for (const block of [...article.children]) {
    if (!block.matches(":is([style], [width]):not(p, table, img)")) continue;
    const box = document.createElement("div");
    box.className = "wide-html";
    block.replaceWith(box);
    box.append(block);
  }
}

/**
 * Markdown rendered by arto-markdown, drawn into the Chat's own shadow root
 * so the Chat's stylesheets reach it.
 */
export class MarkdownView extends LitElement {
  static override properties = {
    source: { attribute: false },
    // The Chat builds both afresh at each of its draws; compared by identity,
    // every message would render again at each word a reply streams in.
    policy: {
      attribute: false,
      hasChanged: (a?: MarkdownPolicy, b?: MarkdownPolicy) => !sameFields(a, b),
    },
    host: {
      attribute: false,
      hasChanged: (a?: MarkdownHost, b?: MarkdownHost) => !sameFields(a, b),
    },
    theme: {},
    streaming: { type: Boolean },
    lineBreaks: { type: Boolean, attribute: "line-breaks" },
  };

  declare source: string;
  declare policy: MarkdownPolicy;
  declare host: MarkdownHost;
  declare theme: "light" | "dark";
  /** Whether the source is still being written, so a block it has not finished waits. */
  declare streaming: boolean;
  /** Whether every newline in the text breaks the line, as in what a user wrote. */
  declare lineBreaks: boolean;
  #viewer: HTMLElement | null = null;
  #html = "";
  #libraries: Library[] = [];
  #blocks: Shown<Element>[] = [];

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override render(): unknown {
    return null;
  }

  protected override updated(): void {
    if (!this.#viewer) {
      this.#viewer = document.createElement("div");
      this.#viewer.className = "markdown-viewer";
      this.append(this.#viewer);
    }
    const theme = this.theme ?? "dark";
    const rendered = render(this.source ?? "", this.policy, this.host, {
      streaming: this.streaming ?? false,
      lineBreaks: this.lineBreaks ?? false,
    });
    if (rendered.html !== this.#html) {
      this.#html = rendered.html;
      this.#libraries = rendered.libraries;
      const article = document.createElement("article");
      article.className = "markdown-body";
      article.innerHTML = rendered.html;
      this.#keepDrawn(article, theme);
      boxWideHtml(article);
      this.#viewer.replaceChildren(article);
    }
    void draw(this.#viewer, this.#libraries, theme, this.policy.highlight !== "off");
  }

  /**
   * Puts back into `article` each block already drawn from the same source,
   * so a message that grows keeps its diagrams and coloured code as they
   * are instead of drawing them again.
   */
  #keepDrawn(article: HTMLElement, theme: "light" | "dark"): void {
    const settings = { theme, highlight: this.policy.highlight, mermaid: this.policy.mermaid };
    const blocks = [...article.querySelectorAll(DRAWN_BLOCKS)].filter(
      (block) => !block.parentElement?.closest(DRAWN_BLOCKS),
    );
    const keys = blocks.map((block) => blockKey(block.outerHTML, settings));
    const nodes = kept(this.#blocks, keys);
    this.#blocks = blocks.map((block, i) => {
      const node = nodes[i];
      if (node) block.replaceWith(node);
      return { key: keys[i] ?? "", node: node ?? block };
    });
  }
}

if (!customElements.get("adroit-markdown")) customElements.define("adroit-markdown", MarkdownView);
