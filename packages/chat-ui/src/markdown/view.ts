import type { PathLookup, TextReferences } from "@adroit-app/chat-core";
import type { Library } from "@arto-app/markdown/wasm";
import { LitElement, type PropertyValues } from "lit";
import { blockKey, kept, type Shown } from "./blocks.ts";
import { draw, render } from "./frontend.ts";
import { PathLinker, unlinkPaths } from "./path-links.ts";
import { linkReferences } from "./reference-links.ts";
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
    paths: { attribute: false },
    references: { attribute: false },
  };

  declare source: string;
  declare policy: MarkdownPolicy;
  declare host: MarkdownHost;
  declare theme: "light" | "dark";
  /** Whether the source is still being written, so a block it has not finished waits. */
  declare streaming: boolean;
  /** Whether every newline in the text breaks the line, as in what a user wrote. */
  declare lineBreaks: boolean;
  /** Which files are there, to link the absolute paths in the text that name one; without it, none is linked. */
  declare paths: PathLookup | null | undefined;
  /** What the host opens by its name in the text, to link it; without it, nothing is. */
  declare references: TextReferences | null | undefined;
  #viewer: HTMLElement | null = null;
  #html = "";
  #libraries: Library[] = [];
  #blocks: Shown<Element>[] = [];
  readonly #linker = new PathLinker();
  #colouring: MutationObserver | null = null;

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override render(): unknown {
    return null;
  }

  protected override updated(changed: PropertyValues<this>): void {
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
    // A path cut off at the end of a growing text may be a longer one once it is complete.
    const relink = changed.has("paths") || (this.paths && changed.has("streaming"));
    if (rendered.html !== this.#html || relink) {
      this.#html = rendered.html;
      this.#libraries = rendered.libraries;
      const article = document.createElement("article");
      article.className = "markdown-body";
      article.innerHTML = rendered.html;
      this.#keepDrawn(article, theme);
      boxWideHtml(article);
      // A code block kept from an earlier draw holds the links drawn under the lookup of then.
      if (changed.has("paths")) unlinkPaths(article);
      this.#linkPaths(article);
      this.#viewer.replaceChildren(article);
      this.#watchColouring(article);
    } else if (changed.has("references") || (this.references && changed.has("streaming"))) {
      const article = this.#viewer.firstElementChild;
      if (article instanceof HTMLElement) this.#linkReferences(article);
    }
    void draw(this.#viewer, this.#libraries, theme, this.policy.highlight !== "off");
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#colouring?.disconnect();
  }

  /**
   * Links the paths in a code block again once the highlighter has coloured
   * it: it writes the block's markup anew, in pieces, which takes the links
   * with it. Colouring comes when the block nears the viewport, at no time
   * the draw can wait for.
   */
  #watchColouring(article: HTMLElement): void {
    this.#colouring?.disconnect();
    this.#colouring = new MutationObserver((records) => {
      if (!this.paths || this.#viewer?.firstElementChild !== article) return;
      const coloured = records.some(
        ({ target }) => target instanceof HTMLElement && target.dataset.highlighted === "yes",
      );
      if (coloured) this.#linkPaths(article);
    });
    this.#colouring.observe(article, {
      attributes: true,
      attributeFilter: ["data-highlighted"],
      subtree: true,
    });
  }

  /** Links the paths in the text that are there by now. */
  lookAgain(): void {
    const article = this.#viewer?.firstElementChild;
    if (article instanceof HTMLElement) this.#linkPaths(article);
  }

  #linkReferences(article: HTMLElement): void {
    linkReferences(article, this.references ?? null, this.streaming ?? false);
  }

  /**
   * Links the paths known to be there, so that a message drawn again keeps
   * its links, and asks for the others: those there are linked once answered,
   * unless the text was drawn again by then.
   */
  #linkPaths(article: HTMLElement): void {
    const paths = this.paths;
    if (!paths) {
      this.#linkReferences(article);
      return;
    }
    const named = this.#linkBoth(article, paths);
    void paths.ask(named)?.then(() => {
      if (this.paths === paths && this.#viewer?.firstElementChild === article) {
        this.#linkBoth(article, paths);
      }
    });
  }

  /** Links paths first, over whole text: a reference's link within a path would cut it short. */
  #linkBoth(article: HTMLElement, paths: PathLookup): Set<string> {
    linkReferences(article, null, false);
    const named = this.#linker.link(article, paths, this.streaming ?? false);
    this.#linkReferences(article);
    return named;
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
