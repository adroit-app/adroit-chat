import { type ChatError, errorDetails } from "@adroit-app/chat-core";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { icon } from "./icons.ts";
import { markdownSheet } from "./markdown/frontend.ts";
import { fenced, SAFE_MARKDOWN } from "./markdown/render.ts";
import "./markdown/view.ts";
import { RevealedScrollbars, scrollbarStyles } from "./scrollbars.ts";
import { chatStyles, documentTokens, tokens } from "./styles.ts";

/** Error details name no files: nothing in them resolves against a folder. */
const NO_FILES = { basePath: "/.chat.md" };

/**
 * A whole error, its code, message and data, as the Chat opens it under the
 * line that says why something failed: for a host that says why outside the
 * Chat to show the rest the same way.
 */
export class AdroitErrorDetails extends LitElement {
  static {
    AdroitErrorDetails.addInitializer((element) => new RevealedScrollbars(element));
  }

  static override properties = {
    error: { attribute: false },
    theme: { reflect: true },
    wrap: { type: Boolean, reflect: true },
    flush: { type: Boolean, reflect: true },
  };

  declare error: ChatError | null;
  declare theme: "light" | "dark" | undefined;
  /** Long lines wrap; unset, they scroll. The box's own button switches it. */
  declare wrap: boolean;
  /** Edge to edge, with no frame but the line under it, as under a bar. */
  declare flush: boolean;

  #dark = window.matchMedia("(prefers-color-scheme: dark)");

  constructor() {
    super();
    this.error = null;
    this.wrap = true;
    this.flush = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#dark.addEventListener("change", this.#retheme);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#dark.removeEventListener("change", this.#retheme);
  }

  #retheme = (): void => {
    this.requestUpdate();
  };

  protected override firstUpdated(changed: PropertyValues<this>): void {
    super.firstUpdated(changed);
    const root = this.renderRoot as ShadowRoot;
    root.adoptedStyleSheets = [markdownSheet(), ...root.adoptedStyleSheets];
  }

  protected override render(): TemplateResult | typeof nothing {
    if (!this.error) return nothing;
    const theme = this.theme ?? (this.#dark.matches ? "dark" : "light");
    return html`<div class="chat">
      <div class="tool-box error-box">
        <div class="section error ${this.wrap ? "wrap" : "scroll"}">
          <div class="label">
            <span>Error</span>
            <button
              class="wrap-toggle"
              aria-pressed=${this.wrap ? "false" : "true"}
              title=${this.wrap ? "Don't wrap long lines: scroll them instead" : "Wrap long lines"}
              @click=${() => {
                this.wrap = !this.wrap;
              }}
            >
              ${icon(this.wrap ? "arrowsHorizontal" : "textWrap", 11)}${
                this.wrap ? "No wrap" : "Wrap"
              }
            </button>
          </div>
          <div class="body">
            <adroit-markdown
              .source=${fenced("json", errorDetails(this.error))}
              .policy=${SAFE_MARKDOWN}
              .host=${NO_FILES}
              theme=${theme}
            ></adroit-markdown>
          </div>
        </div>
      </div>
    </div>`;
  }

  static override styles = [
    tokens,
    chatStyles,
    scrollbarStyles,
    documentTokens,
    css`
      :host {
        display: block;
      }
      .chat {
        height: auto;
        display: block;
        background: transparent;
      }
      :host([flush]) .tool-box {
        margin: 0;
        max-height: 40vh;
        overflow: auto;
        border-width: 0 0 1px;
        border-radius: 0;
      }
    `,
  ];
}

if (!customElements.get("adroit-error-details")) {
  customElements.define("adroit-error-details", AdroitErrorDetails);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-error-details": AdroitErrorDetails;
  }
}
