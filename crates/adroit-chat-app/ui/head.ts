// The adroit-chat window's header over the Chat: the session's name, the
// agent, how its work stands, and what it has used. What the session runs
// with, and the context window's use, are the Chat's composer's to show.
import {
  type ChatController,
  type ChatState,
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
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#count(false);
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
    return html`<header class="head">
        ${this.#name(state)}
        ${this._renaming ? nothing : html`${this.#about()}<span class="spacer"></span>`}
        ${this.#account(state)} ${this.#status(state)}
        ${this.#usage(state)}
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

  /** Which agent runs the session; what it runs with is the Chat's composer's to show. */
  #about(): TemplateResult | typeof nothing {
    const name = this.agent?.name;
    if (!name) return nothing;
    return html`<span class="about" title="Agent: ${name}"><span class="agent">${name}</span></span>`;
  }

  #account(state: ChatState | null): TemplateResult | typeof nothing {
    const account = state?.account;
    if (!account) return nothing;
    if (!account.signedIn) return html`<span class="status blocked">Signed out</span>`;
    return account.label
      ? html`<span class="meta account" title="Signed in">${account.label}</span>`
      : nothing;
  }

  /** What the session is doing and for how long; on the user's turn, how the last turn ended if not well. */
  #status(state: ChatState | null): TemplateResult | typeof nothing {
    if (!state) return nothing;
    const mark = sessionMark(sessionStatus(state), Date.now());
    const ended = mark.tone === null ? this.#ended(turnStatus(state)) : nothing;
    if (ended !== nothing) return ended;
    const tone = mark.tone === "run" ? "running" : mark.tone === "wait" ? "blocked" : "";
    return html`<span class="status ${tone}"
      >${mark.word}${mark.elapsed === null ? nothing : ` · ${mark.elapsed}`}</span
    >`;
  }

  #ended(status: TurnStatus | null): TemplateResult | typeof nothing {
    switch (status?.kind) {
      case "failed": {
        const why = status.error?.summary ?? "";
        return html`<span class="status failed" title=${why}>failed: ${why}</span>`;
      }
      case "interrupted":
        return html`<span class="status cancelled">interrupted</span>`;
      case "stopped":
        return html`<span class="status cancelled"
          >stopped: ${status.reason.replaceAll("_", " ")}</span
        >`;
      default:
        return nothing;
    }
  }

  /** What the last turn used and what the session has cost; how full the context is, the composer shows. */
  #usage(state: ChatState | null): TemplateResult {
    const usage = state ? turnUsage(state) : null;
    const cost = state?.context?.cost;
    return html`${
      usage
        ? html`<span class="meta">${tokens(usage.inputTokens)} in · ${tokens(usage.outputTokens)} out</span>`
        : nothing
    }${
      cost
        ? html`<span class="sep"></span><span class="meta cost" title="What the session has cost"
            >${money(cost)}</span
          >`
        : nothing
    }`;
  }

  static override styles = [
    chatTokens,
    css`
      :host {
        display: block;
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
        gap: calc(10 * var(--px));
        min-height: calc(34 * var(--px));
        padding: 0 calc(16 * var(--px));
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
      /* Which agent runs: the title keeps its room before it. */
      .about {
        flex: 0 100 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: calc(11.5 * var(--px));
        color: var(--text-3);
      }
      .about .agent {
        color: var(--text-2);
      }
      .meta {
        flex: none;
        font-family: var(--mono);
        font-size: calc(11 * var(--px));
        color: var(--text-3);
        white-space: nowrap;
      }
      .account {
        flex: 0 1 auto;
        max-width: 30%;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .status {
        flex: 0 1 auto;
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
      .status.cancelled,
      .status.blocked {
        color: var(--wait);
      }
      .status.running {
        color: var(--run);
      }
      .sep {
        flex: none;
        width: 1px;
        height: calc(14 * var(--px));
        background: var(--line-strong);
      }
    `,
  ];
}

customElements.define("adroit-chat-head", AdroitChatHead);

declare global {
  interface HTMLElementTagNameMap {
    "adroit-chat-head": AdroitChatHead;
  }
}
