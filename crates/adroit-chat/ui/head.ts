// The adroit-chat window's header over the Chat: the session's name, the
// agent with its settings, how its work stands, and what it has used.
import {
  type ChatController,
  type ChatState,
  contextShare,
  money,
  type SessionSetting,
  type SettingChoice,
  type SettingOption,
  type StartedWith,
  sessionSettings,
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
} from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import alertCircle from "@tabler/icons/outline/alert-circle.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import chevronRight from "@tabler/icons/outline/chevron-right.svg?raw";
import x from "@tabler/icons/outline/x.svg?raw";

/** A Tabler icon, outline style, `size` pixels at the Chat's scale, as the Chat draws them. */
function icon(svg: string, size: number): TemplateResult {
  return html`<span class="icon" style="--icon:calc(${size} * var(--px))" aria-hidden="true"
    >${unsafeHTML(svg)}</span
  >`;
}

/** The agent the window runs, with the model and mode it was started with. */
export type HeadAgent = { name: string } & StartedWith;

export class AdroitChatHead extends LitElement {
  static override properties = {
    chat: { attribute: false },
    agent: { attribute: false },
    theme: { reflect: true },
    fontScale: { type: Number, attribute: "font-scale" },
    _state: { state: true },
    _title: { state: true },
    _renaming: { state: true },
    _details: { state: true },
  };

  /** The Chat this header names: its title, its session's state, and renaming it. */
  declare chat: AdroitChat | null;
  /** The agent the window runs; what the agent reports of its settings stands over the model and mode. */
  declare agent: HeadAgent | null;
  declare theme: "light" | "dark" | undefined;
  /** The Chat's `fontScale`, so the header scales with it. */
  declare fontScale: number | null;
  declare _state: ChatState | null;
  declare _title: string;
  declare _renaming: boolean;
  /** The whole error of a refused change is open under its line. */
  declare _details: boolean;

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
    this._details = false;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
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
        ${this._renaming ? nothing : html`${this.#about(state)}<span class="spacer"></span>`}
        ${this.#account(state)} ${this.#status(state ? turnStatus(state) : null)}
        ${this.#usage(state)}
      </header>
      ${this.#configError(state)}`;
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

  /** Which agent runs the session, with its model, effort and mode as far as they are known. */
  #about(state: ChatState | null): TemplateResult | typeof nothing {
    const change = state?.configChange ?? null;
    const settings = sessionSettings(state?.configOptions ?? [], this.agent ?? {}, change);
    const name = this.agent?.name;
    if (!name && settings.length === 0) return nothing;
    const lines = [
      ...(name ? [`Agent: ${name}`] : []),
      ...settings.map((s) => `${s.label}: ${s.value}`),
    ];
    const changeable = this.#controller?.canSetConfigOption === true;
    return html`<span class="about" title=${lines.join("\n")}
      >${name ? html`<span class="agent">${name}</span>` : nothing}${settings.map((s) =>
        s.option && changeable
          ? this.#settingSelect(s, s.option, change?.configId === s.option.configId)
          : html`<span class=${`setting ${s.category}`}><span class="value">${s.value}</span></span>`,
      )}</span
    >`;
  }

  /**
   * A setting the agent reports, as a select over its value: the value reads
   * as the header's text, and the select, laid over it unseen, takes the
   * click and the keys, so it is reached with Tab and changed as any select.
   */
  #settingSelect(
    setting: SessionSetting,
    option: SettingOption,
    changing: boolean,
  ): TemplateResult {
    const groups = new Map<string | null, SettingChoice[]>();
    for (const choice of option.choices) {
      groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
    }
    const choices = (list: SettingChoice[]) =>
      list.map(
        (c) =>
          html`<option value=${c.value} ?selected=${c.value === option.current} title=${c.description ?? ""}>${c.name}</option>`,
      );
    return html`<span class=${`setting ${setting.category} changeable${changing ? " changing" : ""}`}
      ><span class="value">${setting.value}</span>${icon(chevronDown, 9)}<select
        aria-label=${setting.label}
        aria-busy=${changing ? "true" : "false"}
        .value=${live(option.current)}
        @change=${(e: Event) => {
          this.#controller?.setConfigOption(option.configId, (e.target as HTMLSelectElement).value);
          // A change not sent, as while another waits, leaves the select on the value shown.
          this.requestUpdate();
        }}
      >${[...groups].map(([group, list]) =>
        group === null ? choices(list) : html`<optgroup label=${group}>${choices(list)}</optgroup>`,
      )}</select></span
    >`;
  }

  #account(state: ChatState | null): TemplateResult | typeof nothing {
    const account = state?.account;
    if (!account) return nothing;
    if (!account.signedIn) return html`<span class="status blocked">Signed out</span>`;
    return account.label
      ? html`<span class="meta account" title="Signed in">${account.label}</span>`
      : nothing;
  }

  #status(status: TurnStatus | null): TemplateResult | typeof nothing {
    switch (status?.kind) {
      case "working":
        return html`<span class="status running">Working</span>`;
      case "waiting":
        return html`<span class="status blocked">Waiting for you</span>`;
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

  #usage(state: ChatState | null): TemplateResult {
    const usage = state ? turnUsage(state) : null;
    const context = state?.context;
    return html`${
      usage
        ? html`<span class="meta">${tokens(usage.inputTokens)} in · ${tokens(usage.outputTokens)} out</span>`
        : nothing
    }${
      context
        ? html`<span class="sep"></span
            ><span class="meta context" title="${context.used} of ${context.size} tokens"
              >${contextShare(context)} of context${context.cost ? html` · ${money(context.cost)}` : nothing}</span
            >`
        : nothing
    }`;
  }

  /** Why the last change to a setting did not take, until the user lets it go or changes one again. */
  #configError(state: ChatState | null): TemplateResult | typeof nothing {
    const failed = state?.configError;
    if (!failed) return nothing;
    const option = state.configOptions.find((o) => o.configId === failed.configId);
    return html`<div class="config-error" role="alert">
        ${icon(alertCircle, 12)}
        <span class="why">Could not change ${option?.name ?? failed.configId}: ${failed.error.summary}</span>
        <button
          class="details"
          aria-expanded=${this._details ? "true" : "false"}
          @click=${() => {
            this._details = !this._details;
          }}
        >
          <span class="chevron">${icon(chevronRight, 11)}</span>Details
        </button>
        <button
          class="dismiss"
          @click=${() => {
            this._details = false;
            this.#controller?.dismissConfigError();
          }}
        >
          ${icon(x, 11)} Dismiss
        </button>
      </div>
      ${
        this._details
          ? html`<adroit-error-details
              flush
              .error=${failed.error}
              theme=${this.theme ?? nothing}
            ></adroit-error-details>`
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
      .chevron {
        display: inline-flex;
        flex: none;
        align-items: center;
        align-self: center;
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
      /* Which agent runs, and as what: the title keeps its room before it. */
      .about {
        flex: 0 100 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: calc(11.5 * var(--px));
        /*
         * A setting's box fills the line, so what marks its hover and focus
         * clears the text. Odd, as the header's height inside its line is, so
         * the box sits on whole pixels: half a pixel blurs the mark's edges.
         */
        line-height: calc(21 * var(--px));
        color: var(--text-3);
      }
      .about > span + span::before {
        content: "·";
        margin: 0 calc(5 * var(--px));
        color: var(--text-4);
      }
      .about .agent {
        color: var(--text-2);
      }
      .setting.changeable {
        position: relative;
        display: inline-block;
        vertical-align: top;
        padding: 0 calc(4 * var(--px));
        border-radius: calc(4 * var(--px));
        cursor: pointer;
      }
      /* The separator stays outside what a hover or a focus marks. */
      .about > span + span.changeable {
        margin-left: calc(11 * var(--px));
      }
      .about > span + span.changeable::before {
        position: absolute;
        right: 100%;
        margin: 0 calc(4 * var(--px)) 0 0;
      }
      .setting.changeable:hover {
        background: var(--raised);
        color: var(--text-2);
      }
      .setting.changeable:has(select:focus-visible) {
        box-shadow: inset 0 0 0 calc(1.5 * var(--px)) var(--run);
        color: var(--text-2);
      }
      .setting.changeable svg {
        margin-left: calc(2 * var(--px));
        vertical-align: middle;
        opacity: 0.7;
      }
      .setting.changing {
        color: var(--run);
      }
      .setting select {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        opacity: 0;
        font: inherit;
        cursor: pointer;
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
      /* Why a change to a setting did not take, under the header. */
      .config-error {
        display: flex;
        align-items: center;
        gap: calc(6 * var(--px));
        padding: calc(5 * var(--px)) calc(16 * var(--px));
        border-bottom: 1px solid var(--line);
        background: var(--fail-tint);
        font-size: calc(12 * var(--px));
        color: var(--fail);
      }
      .config-error .why {
        flex: 1;
        min-width: 0;
      }
      .config-error button {
        display: inline-flex;
        align-items: center;
        gap: calc(3 * var(--px));
        padding: 0 calc(6 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(4 * var(--px));
        background: transparent;
        font-size: calc(11 * var(--px));
        color: var(--text-2);
        cursor: pointer;
      }
      .config-error button.details {
        border: 0;
      }
      .config-error .details .chevron {
        transition: transform 0.12s;
      }
      .config-error .details[aria-expanded="true"] .chevron {
        transform: rotate(90deg);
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
