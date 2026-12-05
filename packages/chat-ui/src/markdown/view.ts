import type { Library } from "@arto-app/markdown/wasm";
import { LitElement } from "lit";
import { draw, render } from "./frontend.ts";
import type { MarkdownHost, MarkdownPolicy } from "./render.ts";

/**
 * Markdown rendered by arto-markdown, drawn into the Chat's own shadow root
 * so the Chat's stylesheets reach it.
 */
export class MarkdownView extends LitElement {
  static override properties = {
    source: { attribute: false },
    policy: { attribute: false },
    host: { attribute: false },
    theme: {},
  };

  declare source: string;
  declare policy: MarkdownPolicy;
  declare host: MarkdownHost;
  declare theme: "light" | "dark";
  #viewer: HTMLElement | null = null;
  #html = "";
  #libraries: Library[] = [];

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
    const rendered = render(this.source ?? "", this.policy, this.host);
    if (rendered.html !== this.#html) {
      this.#html = rendered.html;
      this.#libraries = rendered.libraries;
      this.#viewer.innerHTML = `<article class="markdown-body">${rendered.html}</article>`;
    }
    void draw(this.#viewer, this.#libraries, this.theme ?? "dark", this.policy.highlight !== "off");
  }
}

if (!customElements.get("adroit-markdown")) customElements.define("adroit-markdown", MarkdownView);
