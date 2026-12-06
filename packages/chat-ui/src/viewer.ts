import type { OpenImage } from "@adroit-app/chat-core";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { icon } from "./icons.ts";
import { type ImageActions, type ShareItem, shareItems } from "./image-actions.ts";
import { tokens } from "./styles.ts";
import { centred, fitScale, panned, type View, wheelFactor, zoomedAt } from "./view.ts";

/** How much one step of the zoom keys or buttons zooms. */
const STEP = 1.25;

/** How far a fitted image stays from the canvas's edges, as Arto's viewer keeps it. */
const MARGIN = 40;

/**
 * One image on its own, as a window shows it: fitted to the window at
 * first, zoomed about the pointer with the wheel or a pinch, with the
 * buttons or + and -, panned by dragging, shown at its own size with 1 and
 * fitted again with 0 or a double click, copied, and shared as far as the
 * host's `actions` go. A `closable` viewer, laid over a page, has a close
 * button and closes on Escape, saying so with `close`.
 */
export class AdroitImageViewer extends LitElement {
  static override properties = {
    image: { attribute: false },
    theme: { reflect: true },
    actions: { attribute: false },
    closable: { type: Boolean },
    _menu: { state: true },
    _view: { state: true },
    _fit: { state: true },
    _note: { state: true },
  };

  declare image: OpenImage | null;
  declare theme: "light" | "dark" | undefined;
  /** What the host does with the image beyond the page. */
  declare actions: ImageActions | null;
  declare closable: boolean;
  /** The More menu is open: opening, showing, copying the path of and sharing the image. */
  declare _menu: boolean;
  declare _view: View;
  /** The image follows the window's size, fitted whole. */
  declare _fit: boolean;
  /** What the last copy did, said for a moment. */
  declare _note: string | null;

  #natural = { width: 0, height: 0 };
  #drag: { x: number; y: number } | null = null;
  #resize = new ResizeObserver(() => {
    if (this._fit) this.fit();
  });

  constructor() {
    super();
    this.image = null;
    this.theme = undefined;
    this.actions = null;
    this.closable = false;
    this._menu = false;
    this._view = { scale: 1, x: 0, y: 0 };
    this._fit = true;
    this._note = null;
  }

  get #src(): string {
    const image = this.image;
    if (!image) return "";
    return image.data
      ? `data:${image.mimeType ?? "image/png"};base64,${image.data}`
      : (image.src ?? "");
  }

  get #box(): { width: number; height: number } {
    const canvas = this.renderRoot.querySelector<HTMLElement>(".canvas");
    return { width: canvas?.clientWidth ?? 0, height: canvas?.clientHeight ?? 0 };
  }

  /** Shows the image whole, never larger than its own size. */
  fit(): void {
    this._fit = true;
    this._view = centred(this.#natural, this.#box, fitScale(this.#natural, this.#box, MARGIN));
  }

  /** Shows the image at its own size, centred. */
  actualSize(): void {
    this._fit = false;
    this._view = centred(this.#natural, this.#box, 1);
  }

  /** Zooms by `factor` about `at`, the canvas's centre unless given. */
  zoom(factor: number, at?: { x: number; y: number }): void {
    const box = this.#box;
    this._fit = false;
    this._view = zoomedAt(this._view, factor, at ?? { x: box.width / 2, y: box.height / 2 });
  }

  /** Copies the image to the clipboard: the host's way, or the page's as PNG, which every app pastes. */
  async copy(): Promise<void> {
    const img = this.renderRoot.querySelector<HTMLImageElement>(".canvas img");
    await this.#say("copy", async () => {
      if (!img) throw new Error("no image");
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("the image could not be drawn");
      context.drawImage(img, 0, 0);
      if (this.actions?.copyImage) {
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        await this.actions.copyImage({ width: canvas.width, height: canvas.height, rgba: data });
        return "Copied";
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("the image could not be drawn");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return "Copied";
    });
  }

  /** Runs `item` of the share menu, a sheet shown next to `anchor`. */
  async share(item: ShareItem["id"], anchor?: DOMRect): Promise<void> {
    const image = this.image;
    this._menu = false;
    // The item goes with the menu: the viewer keeps the keys.
    this.focus();
    if (!image) return;
    const actions = this.actions;
    await this.#say(item === "copy-path" ? "copy the path" : "share", async () => {
      switch (item) {
        case "open":
          await actions?.openWithApp?.(image);
          return null;
        case "reveal":
          await actions?.reveal?.(image);
          return null;
        case "copy-path": {
          const path = image.path ?? "";
          if (actions?.copyText) await actions.copyText(path);
          else await navigator.clipboard.writeText(path);
          return "Path copied";
        }
        case "share":
          await actions?.share?.(image, anchor ?? this.getBoundingClientRect());
          return null;
      }
    });
  }

  /** Says what `act` did, or that it could not `what`, for a moment. */
  async #say(what: string, act: () => Promise<string | null>): Promise<void> {
    try {
      this._note = await act();
    } catch (error) {
      this._note = `Could not ${what}: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (this._note === null) return;
    setTimeout(() => {
      this._note = null;
    }, 2000);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("keydown", this.#onKey);
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener("keydown", this.#onKey);
    document.removeEventListener("pointerdown", this.#onOutside, true);
    this.#resize.disconnect();
  }

  protected override firstUpdated(): void {
    const canvas = this.renderRoot.querySelector(".canvas");
    if (canvas) this.#resize.observe(canvas);
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("image")) this._fit = true;
    if (changed.has("_menu")) {
      // Listened for only while the menu is open, on the document, to hear a press anywhere.
      if (this._menu) document.addEventListener("pointerdown", this.#onOutside, true);
      else document.removeEventListener("pointerdown", this.#onOutside, true);
    }
  }

  /** Closes the menu on a press anywhere but on it or the button that opens it. */
  #onOutside = (e: PointerEvent): void => {
    const holder = this.renderRoot.querySelector(".share");
    if (holder && e.composedPath().includes(holder)) return;
    this._menu = false;
  };

  #onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      if (this._menu) this._menu = false;
      else if (this.closable) this.#close();
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.altKey) return;
    const command = e.metaKey || e.ctrlKey;
    if (command && e.key === "c") {
      e.preventDefault();
      void this.copy();
      return;
    }
    const act: Record<string, () => void> = {
      "+": () => this.zoom(STEP),
      "=": () => this.zoom(STEP),
      "-": () => this.zoom(1 / STEP),
      "0": () => this.fit(),
      "1": () => this.actualSize(),
    };
    // As in Arto, Cmd (Ctrl) with +, - and 0 zoom too; 1 stays the page's own.
    const run = command && e.key === "1" ? undefined : act[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  };

  #onLoad = (e: Event): void => {
    const img = e.target as HTMLImageElement;
    this.#natural = { width: img.naturalWidth, height: img.naturalHeight };
    this.fit();
  };

  #onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.zoom(wheelFactor(e.deltaY, e.deltaMode), {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  #onDoubleClick = (): void => {
    if (this._fit) this.actualSize();
    else this.fit();
  };

  /** Moves the image to a window of its own, and closes it here. */
  async #openInWindow(): Promise<void> {
    const image = this.image;
    if (!image) return;
    this.#close();
    await this.actions?.openInWindow?.(image);
  }

  #close(): void {
    this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  }

  #onDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.#drag = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  #onMove = (e: PointerEvent): void => {
    const from = this.#drag;
    if (!from) return;
    this._fit = false;
    this._view = panned(this._view, { x: e.clientX - from.x, y: e.clientY - from.y });
    this.#drag = { x: e.clientX, y: e.clientY };
  };

  #onUp = (): void => {
    this.#drag = null;
  };

  protected override render(): TemplateResult {
    const { scale, x, y } = this._view;
    const items = this.image ? shareItems(this.actions, this.image) : [];
    return html`<div class="viewer">
      <header>
        <span class="name" title=${this.image?.path ?? nothing}>${this.image?.name ?? "Image"}</span>
        <span class="controls">
          <button title="Zoom out (-)" aria-label="Zoom out" @click=${() => this.zoom(1 / STEP)}>
            ${icon("zoomOut", 14)}
          </button>
          <span class="scale" aria-live="polite">${Math.round(scale * 100)}%</span>
          <button title="Zoom in (+)" aria-label="Zoom in" @click=${() => this.zoom(STEP)}>
            ${icon("zoomIn", 14)}
          </button>
          <button
            class=${this._fit ? "on" : ""}
            title="Fit the window (0, or a double click)"
            @click=${() => this.fit()}
          >Fit</button>
          <button title="Actual size (1)" @click=${() => this.actualSize()}>Actual size</button>
          <span class="rule"></span>
          <button class="copy" title="Copy the image (Cmd+C)" aria-label="Copy the image" @click=${() => void this.copy()}>
            ${icon("copy", 14)}
          </button>
          ${
            items.length > 0
              ? html`<span class="share">
                  <button
                    class=${this._menu ? "on" : ""}
                    title="More"
                    aria-label="More"
                    aria-haspopup="menu"
                    aria-expanded=${this._menu ? "true" : "false"}
                    @click=${() => {
                      this._menu = !this._menu;
                    }}
                  >
                    ${icon("dots", 14)}
                  </button>
                  ${this._menu ? this.#menu(items) : nothing}
                </span>`
              : nothing
          }
          ${
            this.closable && this.actions?.openInWindow
              ? html`<button class="pop-out" title="Open in a window" aria-label="Open in a window" @click=${() => void this.#openInWindow()}>
                  ${icon("appWindow", 14)}
                </button>`
              : nothing
          }
          ${
            this.closable
              ? html`<button class="close" title="Close (Esc)" aria-label="Close" @click=${() => this.#close()}>
                  ${icon("x", 14)}
                </button>`
              : nothing
          }
        </span>
      </header>
      <div
        class="canvas"
        @wheel=${this.#onWheel}
        @dblclick=${this.#onDoubleClick}
        @pointerdown=${this.#onDown}
        @pointermove=${this.#onMove}
        @pointerup=${this.#onUp}
        @pointercancel=${this.#onUp}
      >
        <img
          alt=${this.image?.name ?? ""}
          src=${this.#src}
          draggable="false"
          style="transform: translate(${x}px, ${y}px) scale(${scale})"
          @load=${this.#onLoad}
        />
      </div>
      ${this._note ? html`<div class="note" role="status">${this._note}</div>` : nothing}
    </div>`;
  }

  #menu(items: ShareItem[]): TemplateResult {
    const icons = {
      open: "externalLink",
      reveal: "folderOpen",
      "copy-path": "link",
      share: "share",
    } as const;
    return html`<div class="menu" role="menu">
      ${items.map(
        (item) => html`<button
          role="menuitem"
          data-item=${item.id}
          @click=${(e: Event) =>
            void this.share(item.id, (e.currentTarget as HTMLElement).getBoundingClientRect())}
        >
          ${icon(icons[item.id], 14)}<span>${item.label}</span>
        </button>`,
      )}
    </div>`;
  }

  static override styles = [
    tokens,
    css`
      :host {
        display: block;
        height: 100%;
        background: var(--ground);
        color: var(--text);
        font: calc(12.5 * var(--px)) / 1.4 var(--sans);
        outline: none;
      }
      .viewer {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        height: 100%;
        position: relative;
      }
      header {
        display: flex;
        align-items: center;
        gap: calc(12 * var(--px));
        padding: calc(8 * var(--px)) calc(12 * var(--px));
        border-bottom: 1px solid var(--line);
        background: var(--panel);
      }
      .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 600;
      }
      .controls {
        display: inline-flex;
        align-items: center;
        gap: calc(4 * var(--px));
      }
      .controls button {
        display: inline-flex;
        align-items: center;
        min-width: calc(28 * var(--px));
        height: calc(28 * var(--px));
        justify-content: center;
        padding: 0 calc(8 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(7 * var(--px));
        background: var(--raised);
        color: var(--text);
        font: inherit;
        cursor: pointer;
      }
      .rule {
        width: 1px;
        height: calc(18 * var(--px));
        margin: 0 calc(4 * var(--px));
        background: var(--line-strong);
      }
      .share {
        position: relative;
        display: inline-flex;
      }
      .menu {
        position: absolute;
        top: calc(100% + calc(4 * var(--px)));
        right: 0;
        z-index: 2;
        display: flex;
        flex-direction: column;
        min-width: calc(220 * var(--px));
        padding: calc(4 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(8 * var(--px));
        background: var(--panel);
        box-shadow: 0 calc(8 * var(--px)) calc(24 * var(--px)) rgba(0, 0, 0, 0.24);
      }
      .controls .menu button {
        justify-content: flex-start;
        gap: calc(8 * var(--px));
        height: calc(30 * var(--px));
        border: 0;
        background: transparent;
        text-align: left;
        white-space: nowrap;
      }
      .controls .menu button:hover,
      .controls .menu button:focus-visible {
        background: var(--select);
      }
      .controls button.on {
        border-color: var(--run);
        color: var(--run);
      }
      .controls button:focus-visible {
        outline: calc(2 * var(--px)) solid var(--run);
        outline-offset: 1px;
      }
      .icon {
        display: inline-flex;
      }
      .icon svg {
        width: var(--icon);
        height: var(--icon);
        stroke-width: 1.75;
      }
      .scale {
        min-width: calc(44 * var(--px));
        text-align: center;
        color: var(--text-2);
        font-variant-numeric: tabular-nums;
      }
      .canvas {
        position: relative;
        overflow: hidden;
        cursor: grab;
        touch-action: none;
        background:
          repeating-conic-gradient(var(--panel) 0% 25%, var(--ground) 0% 50%) 0 0 /
          calc(16 * var(--px)) calc(16 * var(--px));
      }
      .canvas:active {
        cursor: grabbing;
      }
      img {
        position: absolute;
        top: 0;
        left: 0;
        transform-origin: 0 0;
        user-select: none;
        max-width: none;
      }
      .note {
        position: absolute;
        bottom: calc(12 * var(--px));
        left: 50%;
        transform: translateX(-50%);
        padding: calc(6 * var(--px)) calc(12 * var(--px));
        border-radius: calc(8 * var(--px));
        background: var(--raised);
        border: 1px solid var(--line-strong);
      }
    `,
  ];
}

if (!customElements.get("adroit-image-viewer")) {
  customElements.define("adroit-image-viewer", AdroitImageViewer);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-image-viewer": AdroitImageViewer;
  }
}
