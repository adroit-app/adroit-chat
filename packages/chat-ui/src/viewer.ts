import type { OpenImage } from "@adroit-app/chat-core";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { icon } from "./icons.ts";
import { tokens } from "./styles.ts";
import { centred, fitScale, panned, type View, zoomedAt } from "./view.ts";

/** How much one step of the zoom keys or buttons zooms. */
const STEP = 1.25;

/**
 * One image on its own, as a window shows it: fitted to the window at
 * first, zoomed with the wheel, the buttons or + and -, panned by dragging,
 * shown at its own size with 1 and fitted again with 0, and copied.
 */
export class AdroitImageViewer extends LitElement {
  static override properties = {
    image: { attribute: false },
    theme: { reflect: true },
    _view: { state: true },
    _fit: { state: true },
    _note: { state: true },
  };

  declare image: OpenImage | null;
  declare theme: "light" | "dark" | undefined;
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
    this._view = centred(this.#natural, this.#box, fitScale(this.#natural, this.#box));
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

  /** Copies the image to the clipboard, as PNG, which every app pastes. */
  async copy(): Promise<void> {
    const img = this.renderRoot.querySelector<HTMLImageElement>("img");
    try {
      if (!img) throw new Error("no image");
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")?.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("the image could not be drawn");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      this._note = "Copied";
    } catch (error) {
      this._note = `Could not copy: ${error instanceof Error ? error.message : String(error)}`;
    }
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
    this.#resize.disconnect();
  }

  protected override firstUpdated(): void {
    const canvas = this.renderRoot.querySelector(".canvas");
    if (canvas) this.#resize.observe(canvas);
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("image")) this._fit = true;
  }

  #onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if ((e.metaKey || e.ctrlKey) && e.key === "c") void this.copy();
      return;
    }
    const act: Record<string, () => void> = {
      "+": () => this.zoom(STEP),
      "=": () => this.zoom(STEP),
      "-": () => this.zoom(1 / STEP),
      "0": () => this.fit(),
      "1": () => this.actualSize(),
    };
    const run = act[e.key];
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
    this.zoom(Math.exp(-e.deltaY / 300), { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  #onDown = (e: PointerEvent): void => {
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
    return html`<div class="viewer">
      <header>
        <span class="name">${this.image?.name ?? "Image"}</span>
        <span class="controls">
          <button title="Zoom out (-)" aria-label="Zoom out" @click=${() => this.zoom(1 / STEP)}>−</button>
          <span class="scale" aria-live="polite">${Math.round(scale * 100)}%</span>
          <button title="Zoom in (+)" aria-label="Zoom in" @click=${() => this.zoom(STEP)}>+</button>
          <button
            class=${this._fit ? "on" : ""}
            title="Fit the window (0)"
            @click=${() => this.fit()}
          >Fit</button>
          <button title="Actual size (1)" @click=${() => this.actualSize()}>Actual size</button>
          <button title="Copy the image" aria-label="Copy the image" @click=${() => void this.copy()}>
            ${icon("copy", 14)}
          </button>
        </span>
      </header>
      <div
        class="canvas"
        @wheel=${this.#onWheel}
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
