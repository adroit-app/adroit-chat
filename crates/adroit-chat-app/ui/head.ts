// The adroit-chat window's header over the Chat: how the session stands, its
// name and for how long, and a menu with the agent, what it has used and
// Stop. What the session runs with, and the context window's use, are the
// Chat's composer's to show.
import {
  type ChatController,
  type ChatState,
  isWorking,
  money,
  sessionStatus,
  type TurnStatus,
  tokens,
  turnStatus,
  turnUsage,
} from "@adroit-app/chat-core";
import {
  type AdroitChat,
  chatTokens,
  FONT_SCALE_PROPERTY,
  fontScaleProperty,
  type IconName,
  icon,
  sessionMark,
} from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";

/** The agent the window runs, by the name the host gives it. */
export type HeadAgent = { name: string };

export class AdroitChatHead extends LitElement {
  static override properties = {
    chat: { attribute: false },
    agent: { attribute: false },
    theme: { reflect: true },
    fontScale: { type: Number, attribute: "font-scale" },
    _state: { state: true },
    _title: { state: true },
    _renaming: { state: true },
    _menu: { state: true },
  };

  /** The Chat this header names: its title, its session's state, and renaming it. */
  declare chat: AdroitChat | null;
  /** The agent the window runs. */
  declare agent: HeadAgent | null;
  declare theme: "light" | "dark" | undefined;
  /** The Chat's `fontScale`, so the header scales with it. */
  declare fontScale: number | null;
  declare _state: ChatState | null;
  declare _title: string;
  declare _renaming: boolean;
  declare _menu: boolean;

  #controller: ChatController | null = null;
  #unsubscribe: (() => void) | null = null;
  #followed: AdroitChat | null = null;

  constructor() {
    super();
    this.chat = null;
    this.agent = null;
    this.fontScale = null;
    this._state = null;
    this._title = "";
    this._renaming = false;
    this._menu = false;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#count(false);
    this.#closeMenu();
    this.#follow(null);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.chat) this.#follow(this.chat);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("chat")) this.#follow(this.chat);
    if (changed.has("fontScale")) {
      const scale = fontScaleProperty(this.fontScale);
      if (scale === null) this.style.removeProperty(FONT_SCALE_PROPERTY);
      else this.style.setProperty(FONT_SCALE_PROPERTY, scale);
    }
  }

  protected override updated(): void {
    const state = this._state;
    this.#count(state !== null && sessionMark(sessionStatus(state), Date.now()).elapsed !== null);
  }

  #ticker: ReturnType<typeof setInterval> | null = null;

  /** While the header counts how long the session has stood, redraws once a second. */
  #count(on: boolean): void {
    if (on && this.#ticker === null) {
      this.#ticker = setInterval(() => this.requestUpdate(), 1000);
    } else if (!on && this.#ticker !== null) {
      clearInterval(this.#ticker);
      this.#ticker = null;
    }
  }

  #follow(chat: AdroitChat | null): void {
    if (this.#followed) {
      this.#followed.removeEventListener("title-change", this.#onTitle);
      this.#followed.removeEventListener("controller-change", this.#onController);
    }
    this.#followed = chat;
    if (chat) {
      chat.addEventListener("title-change", this.#onTitle);
      chat.addEventListener("controller-change", this.#onController);
      this._title = chat.sessionTitle;
    }
    this.#watch(chat?.controller ?? null);
  }

  #onTitle = (event: Event): void => {
    this._title = (event as CustomEvent<{ title: string }>).detail.title;
  };

  #onController = (): void => {
    this.#watch(this.#followed?.controller ?? null);
  };

  #watch(controller: ChatController | null): void {
    if (controller === this.#controller) return;
    this.#unsubscribe?.();
    this.#controller = controller;
    this._state = controller?.state ?? null;
    this.#unsubscribe =
      controller?.subscribe((state) => {
        this._state = state;
      }) ?? null;
  }

  protected override render(): TemplateResult {
    const state = this._state;
    const standing = state ? this.#standing(state) : null;
    return html`<header class="head" @keydown=${this.#onKey}>
        ${standing ? html`<span class="state-glyph ${standing.tone}" title=${standing.title}>${icon(standing.glyph, 13)}</span>` : nothing}
        ${this.#name(state)}
        ${this._renaming ? nothing : html`<span class="spacer"></span>`}
        ${this.#signedOut(state)} ${state ? this.#background(state) : nothing}
        ${standing?.word ?? nothing}
        <button
          class="head-menu"
          title="Session menu"
          aria-haspopup="true"
          aria-expanded=${this._menu ? "true" : "false"}
          @pointerdown=${() => (this.#pressedFrom = deepFocus())}
          @click=${(e: MouseEvent) => (this._menu ? this.#closeMenu(true) : void this.#openMenu(e))}
        >
          ${icon("dots", 15)}
        </button>
        ${this._menu ? this.#menu(state) : nothing}
      </header>`;
  }

  /** The session's name: renamed in place on a click, Enter or F2. */
  #name(state: ChatState | null): TemplateResult {
    const title = this._title;
    if (this._renaming) {
      const done = (save: boolean, input: HTMLInputElement) => {
        if (!this._renaming) return;
        this._renaming = false;
        if (save) void this.chat?.rename(input.value);
      };
      return html`<input
        class="title-field"
        aria-label="The session's title"
        .value=${title}
        @keydown=${(e: KeyboardEvent) => {
          if (e.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            done(true, e.target as HTMLInputElement);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            done(false, e.target as HTMLInputElement);
          }
        }}
        @blur=${(e: Event) => done(false, e.target as HTMLInputElement)}
      />`;
    }
    if (!state || !this.chat) return html`<span class="title">${title}</span>`;
    const start = async () => {
      this._renaming = true;
      await this.updateComplete;
      const field = this.renderRoot.querySelector<HTMLInputElement>(".title-field");
      field?.focus();
      field?.select();
    };
    return html`<button
      class="title"
      title="Rename the session (F2)"
      @click=${start}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== "F2") return;
        e.preventDefault();
        void start();
      }}
    >${title}</button>`;
  }

  /**
   * How much still runs in the background, beside how the session stands:
   * a small blue count that brings the Chat's list of it into view.
   */
  #background(state: ChatState): TemplateResult | typeof nothing {
    const running = sessionStatus(state).background;
    if (running === 0) return nothing;
    return html`<button
      type="button"
      class="state-bg"
      title="Work still running in the background"
      @click=${() => this.chat?.showBackground()}
    >
      ${icon("loader", 11)}${running} running
    </button>`;
  }

  /** Signed out is said on the row: until the user signs in, nothing can go on. */
  #signedOut(state: ChatState | null): TemplateResult | typeof nothing {
    return state?.account && !state.account.signedIn
      ? html`<span class="status blocked">Signed out</span>`
      : nothing;
  }

  /** Where the focus was when the menu opened, to go back to when it closes. */
  #focusedBefore: HTMLElement | null = null;

  // A press on the button moves the focus before its click is told, to
  // nothing in WebKit and to the button in Chromium, so where it was is read
  // at the press.
  #pressedFrom: HTMLElement | null = null;

  // The open menu takes the focus, as a click on its button does not in
  // WebKit: left in the Chat, Escape would be the Chat's (the prompt in
  // Neovim takes every key), and the menu could not be closed from the keys.
  async #openMenu(click: MouseEvent): Promise<void> {
    // A click from the keys (`detail` 0) has no press of its own: one left
    // from a press that never became a click is not where the focus was.
    this.#focusedBefore = (click.detail > 0 ? this.#pressedFrom : null) ?? deepFocus();
    this.#pressedFrom = null;
    this._menu = true;
    document.addEventListener("pointerdown", this.#onOutside, true);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(".menu-panel")?.focus();
  }

  /** Closes the menu; `refocus` gives the focus back to where it was, as a click elsewhere does not. */
  #closeMenu(refocus = false): void {
    this._menu = false;
    document.removeEventListener("pointerdown", this.#onOutside, true);
    const before = this.#focusedBefore;
    this.#focusedBefore = null;
    if (!refocus) return;
    before?.focus();
    // What held the focus may be gone: the title being edited ends when the
    // press takes the focus from it.
    if (!before || deepFocus() !== before) {
      this.renderRoot.querySelector<HTMLElement>(".head-menu")?.focus();
    }
  }

  #onOutside = (event: Event): void => {
    if (!event.composedPath().includes(this)) this.#closeMenu();
  };

  #onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || event.isComposing || !this._menu) return;
    event.preventDefault();
    event.stopPropagation();
    this.#closeMenu(true);
  };

  /**
   * What the row leaves out: the agent, the account, the folder, what the
   * last turn used and what the session has cost, and Stop while it works.
   */
  #menu(state: ChatState | null): TemplateResult {
    const name = this.agent?.name;
    const account = state?.account?.signedIn ? state.account.label : null;
    const folder = this.chat?.cwd ?? null;
    const usage = state ? turnUsage(state) : null;
    const cost = state?.context?.cost;
    const row = (label: string, value: unknown, kind = "") =>
      html`<dt>${label}</dt><dd class=${kind}>${value}</dd>`;
    return html`<div class="menu-panel" role="dialog" aria-label="Session" tabindex="-1">
      <dl>
        ${name ? row("Agent", html`<span class="agent">${name}</span>`, "about") : nothing}
        ${account ? row("Account", account, "account") : nothing}
        ${folder ? row("Folder", folder, "folder") : nothing}
        ${usage ? row("Last turn", `${tokens(usage.inputTokens)} in · ${tokens(usage.outputTokens)} out`) : nothing}
        ${cost ? row("Cost", money(cost), "cost") : nothing}
      </dl>
      ${
        state && isWorking(state)
          ? html`<button
              class="menu-stop"
              @click=${() => {
                this.chat?.stop();
                this.#closeMenu(true);
              }}
            >
              ${icon("playerStop", 13)}Stop
            </button>`
          : nothing
      }
    </div>`;
  }

  /**
   * How the session stands: the glyph at the row's left, in the colour it
   * means, and the words with how long; on the user's turn, how the last turn
   * ended when it did not end well.
   */
  #standing(state: ChatState): {
    glyph: IconName;
    tone: "run" | "wait" | "fail" | "";
    title: string;
    word: TemplateResult;
  } {
    const mark = sessionMark(sessionStatus(state), Date.now());
    const ended = mark.tone === null ? this.#ended(turnStatus(state)) : null;
    if (ended) return ended;
    const words = `${mark.word}${mark.elapsed === null ? "" : ` · ${mark.elapsed}`}`;
    const tone = mark.tone ?? "";
    const kind = tone === "run" ? "running" : tone === "wait" ? "blocked" : "";
    return {
      glyph: mark.glyph,
      tone,
      title: mark.word,
      word: html`<span class="status ${kind}">${words}</span>`,
    };
  }

  #ended(status: TurnStatus | null) {
    switch (status?.kind) {
      case "failed": {
        const why = status.error?.summary ?? "";
        return {
          glyph: "alertCircle" as const,
          tone: "fail" as const,
          title: "Failed",
          word: html`<span class="status failed" title=${why}>failed: ${why}</span>`,
        };
      }
      case "interrupted":
        return {
          glyph: "playerStop" as const,
          tone: "" as const,
          title: "Interrupted",
          word: html`<span class="status cancelled">interrupted</span>`,
        };
      case "stopped":
        return {
          glyph: "playerStop" as const,
          tone: "" as const,
          title: "Stopped",
          word: html`<span class="status cancelled">stopped: ${status.reason.replaceAll("_", " ")}</span>`,
        };
      default:
        return null;
    }
  }

  static override styles = [
    chatTokens,
    css`
      :host {
        display: block;
        /* Over the Chat below it, so the menu can open across it. */
        position: relative;
        z-index: 2;
        background: var(--ground);
        color: var(--text-2);
        font-family: var(--sans);
        /* The Chat's own text, which the header's sizes and line boxes were drawn against. */
        font-size: calc(13 * var(--px));
        line-height: 1.55;
      }
      * {
        box-sizing: border-box;
      }
      button {
        font: inherit;
        color: inherit;
      }
      .head {
        display: flex;
        align-items: center;
        gap: calc(8 * var(--px));
        min-height: calc(34 * var(--px));
        padding: 0 calc(8 * var(--px)) 0 calc(14 * var(--px));
        border-bottom: 1px solid var(--line);
        font-size: calc(12 * var(--px));
        user-select: none;
      }
      .title {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text);
        font-weight: 500;
      }
      button.title {
        margin: 0 calc(-6 * var(--px));
        padding: calc(3 * var(--px)) calc(6 * var(--px));
        border: 0;
        border-radius: calc(5 * var(--px));
        background: transparent;
        font-weight: 500;
        text-align: left;
        cursor: text;
      }
      button.title:hover {
        background: var(--raised);
      }
      button.title:focus-visible {
        outline: calc(2 * var(--px)) solid var(--run);
      }
      .title-field {
        flex: 1;
        min-width: 0;
        margin: 0 calc(-6 * var(--px));
        padding: calc(3 * var(--px)) calc(6 * var(--px));
        border: 1px solid var(--run);
        border-radius: calc(5 * var(--px));
        background: var(--panel);
        color: var(--text);
        font: inherit;
        font-weight: 500;
        outline: none;
      }
      .spacer {
        flex: 1;
      }
      .icon {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
      }
      .icon svg {
        width: var(--icon, calc(14 * var(--px)));
        height: var(--icon, calc(14 * var(--px)));
        stroke-width: 1.75;
      }
      /* Blue only while the agent works, yellow only while it waits on the user, red when the turn failed. */
      .state-glyph {
        display: inline-flex;
        flex: none;
        align-items: center;
        color: var(--text-3);
      }
      .state-glyph.run {
        color: var(--run);
      }
      .state-glyph.run .icon {
        animation: spin 1s linear infinite;
      }
      .state-glyph.wait {
        color: var(--wait);
      }
      .state-glyph.fail {
        color: var(--fail);
      }
      /* Work still running in the background: blue, since it works, whatever the session's state. */
      .state-bg {
        display: inline-flex;
        flex: none;
        align-items: center;
        gap: calc(4 * var(--px));
        height: calc(20 * var(--px));
        padding: 0 calc(6 * var(--px));
        border: 0;
        border-radius: calc(10 * var(--px));
        background: color-mix(in srgb, var(--run) 12%, transparent);
        color: var(--run);
        font-size: calc(11 * var(--px));
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        cursor: pointer;
      }
      .state-bg:hover {
        background: color-mix(in srgb, var(--run) 20%, transparent);
      }
      .state-bg:focus-visible {
        outline: calc(2 * var(--px)) solid var(--run);
        outline-offset: calc(1 * var(--px));
      }
      .state-bg .icon {
        animation: spin 1s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .state-bg .icon,
        .state-glyph.run .icon {
          animation: none;
        }
      }
      .head-menu {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: calc(26 * var(--px));
        height: calc(24 * var(--px));
        padding: 0;
        border: 0;
        border-radius: calc(6 * var(--px));
        background: transparent;
        color: var(--text-3);
        cursor: pointer;
      }
      .head-menu:hover,
      .head-menu[aria-expanded="true"] {
        background: var(--raised);
        color: var(--text);
      }
      .head-menu:focus-visible {
        outline: calc(2 * var(--px)) solid var(--run);
      }
      /* What the row leaves out, under its button at the right. */
      .menu-panel {
        position: absolute;
        top: calc(100% - calc(2 * var(--px)));
        right: calc(8 * var(--px));
        display: flex;
        flex-direction: column;
        gap: calc(4 * var(--px));
        min-width: calc(220 * var(--px));
        max-width: min(calc(360 * var(--px)), calc(100% - calc(16 * var(--px))));
        padding: calc(8 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(8 * var(--px));
        background: var(--panel);
        box-shadow: 0 calc(8 * var(--px)) calc(24 * var(--px)) var(--shadow);
        user-select: text;
        outline: none;
      }
      .menu-panel dl {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: calc(4 * var(--px)) calc(12 * var(--px));
        margin: 0;
        padding: calc(2 * var(--px)) calc(4 * var(--px));
      }
      .menu-panel dt {
        color: var(--text-3);
      }
      .menu-panel dd {
        margin: 0;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text-2);
        font-variant-numeric: tabular-nums;
      }
      .menu-panel dd.about {
        color: var(--text);
      }
      .menu-panel dd.folder {
        font-family: var(--mono);
        font-size: calc(11 * var(--px));
      }
      .menu-stop {
        display: flex;
        align-items: center;
        gap: calc(6 * var(--px));
        padding: calc(4 * var(--px)) calc(6 * var(--px));
        border: 0;
        border-top: 1px solid var(--line);
        border-radius: 0;
        background: transparent;
        color: var(--text);
        text-align: left;
        cursor: pointer;
      }
      .menu-stop:hover {
        background: var(--raised);
      }
      .menu-stop:focus-visible {
        outline: calc(2 * var(--px)) solid var(--run);
        outline-offset: -1px;
      }
      /* The title gives way first: what the session is doing stays whole, up to half the row. */
      .status {
        flex: none;
        min-width: 0;
        max-width: 50%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: calc(11.5 * var(--px));
        color: var(--text-3);
        font-variant-numeric: tabular-nums;
      }
      .status.failed {
        color: var(--fail);
      }
      .status.blocked {
        color: var(--wait);
      }
      .status.running {
        color: var(--run);
      }
    `,
  ];
}

/** The element that holds the focus, looked for inside the shadow roots it is in. */
function deepFocus(): HTMLElement | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused instanceof HTMLElement && focused !== document.body ? focused : null;
}

customElements.define("adroit-chat-head", AdroitChatHead);

declare global {
  interface HTMLElementTagNameMap {
    "adroit-chat-head": AdroitChatHead;
  }
}
