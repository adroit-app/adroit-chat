import { chatError } from "@adroit-app/chat-core";
import { chatTokens, RevealedScrollbars, scrollbarStyles } from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import {
  ago,
  nextSuggestion,
  pickedAction,
  pickerRows,
  type SessionAction,
  type SessionChoice,
  type SessionList,
  sessionList,
  shortId,
} from "./model.ts";

/** A session picked: the `pick` event's detail. */
export interface SessionPicked {
  id: string;
  /** What picking it does: show the window that holds it, continue a copy, or continue it. */
  action: SessionAction;
}

type Listed =
  { state: "asking" } | ({ state: "listed" } & SessionList) | { state: "refused"; why: unknown };

/**
 * The sessions one agent has in one folder, to continue one: searched as
 * the user types, moved through with the arrow keys, picked with Enter, or
 * a copy of it with Mod+Enter. It continues nothing itself: picking is a
 * `pick` event, and Escape or a click beside it a `close` event.
 */
export class AdroitSessionPicker extends LitElement {
  static {
    AdroitSessionPicker.addInitializer((element) => new RevealedScrollbars(element));
  }

  static override properties = {
    agent: {},
    folder: {},
    listSessions: { attribute: false },
    canShow: { type: Boolean, attribute: "can-show" },
    named: {},
    problem: { attribute: false },
    theme: { reflect: true },
    _listed: { state: true },
    _query: { state: true },
    _selected: { state: true },
  };

  /** How the agent is named. */
  declare agent: string;
  /** The folder, as it is shown. */
  declare folder: string;
  /** The agent's sessions in the folder, asked for each time it is given. */
  declare listSessions: (() => Promise<SessionChoice[] | SessionList>) | null;
  /** The host can bring forward a window that holds a session. */
  declare canShow: boolean;
  /** A session to offer first, as the picker was opened for it. */
  declare named: string | null;
  /** Why the session picked did not continue, for the host to say. */
  declare problem: unknown;
  declare theme: "light" | "dark" | undefined;
  declare _listed: Listed;
  declare _query: string;
  declare _selected: number;
  #asking = 0;

  constructor() {
    super();
    this.agent = "";
    this.folder = "";
    this.listSessions = null;
    this.canShow = false;
    this.named = null;
    this.problem = null;
    this.theme = undefined;
    this._listed = { state: "asking" };
    this._query = "";
    this._selected = 0;
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("listSessions")) this.#ask();
    if (changed.has("_query")) this._selected = 0;
  }

  protected override firstUpdated(): void {
    this.renderRoot.querySelector<HTMLInputElement>("#query")?.focus();
  }

  protected override updated(): void {
    this.renderRoot.querySelector(".row.selected")?.scrollIntoView({ block: "nearest" });
  }

  #ask(): void {
    const asking = ++this.#asking;
    const list = this.listSessions;
    if (!list) {
      this._listed = { state: "listed", sessions: [], forks: false };
      return;
    }
    this._listed = { state: "asking" };
    list().then(
      (listed) => {
        if (asking === this.#asking) this._listed = { state: "listed", ...sessionList(listed) };
      },
      (why: unknown) => {
        if (asking === this.#asking) this._listed = { state: "refused", why };
      },
    );
  }

  get #rows(): SessionChoice[] {
    return this._listed.state === "listed"
      ? pickerRows(this._listed.sessions, this._query, this.named)
      : [];
  }

  get #options(): { forks: boolean; canShow: boolean } {
    return {
      forks: this._listed.state === "listed" && this._listed.forks,
      canShow: this.canShow,
    };
  }

  #pick(session: SessionChoice, copy: boolean): void {
    this.dispatchEvent(
      new CustomEvent<SessionPicked>("pick", {
        detail: { id: session.id, action: pickedAction(session, this.#options, copy) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #close(): void {
    this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  }

  #keydown(e: KeyboardEvent): void {
    const rows = this.#rows;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this._selected = Math.max(
        0,
        nextSuggestion(this._selected, e.key === "ArrowDown" ? 1 : -1, rows.length),
      );
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      // The screen behind the picker sends its prompt on Mod+Enter.
      e.stopPropagation();
      const row = rows[this._selected];
      if (row) this.#pick(row, e.metaKey || e.ctrlKey);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.#close();
    } else if (e.key === "Tab") {
      // The search is all the dialog takes focus in; the screen behind waits.
      e.preventDefault();
    }
  }

  #row(session: SessionChoice, index: number, now: number): TemplateResult {
    const action = pickedAction(session, this.#options, false);
    const when = ago(session.updatedAt, now);
    const note = session.open
      ? html`<span class="open">Open in another window · Enter shows it</span>`
      : session.live
        ? html`<span class="warning"
            >Changed ${when || "moments ago"}, may still be running elsewhere${
              action === "fork" ? " · Enter continues a copy" : ""
            }</span
          >`
        : nothing;
    return html`<li
      id="row-${index}"
      role="option"
      class="row ${index === this._selected ? "selected" : ""}"
      aria-selected=${index === this._selected ? "true" : "false"}
      @mousedown=${(e: Event) => e.preventDefault()}
      @mousemove=${() => {
        if (this._selected !== index) this._selected = index;
      }}
      @click=${(e: MouseEvent) => this.#pick(session, e.metaKey || e.ctrlKey)}
    >
      <span class="line">
        <span class="title ${session.title ? "" : "untitled"}">${session.title || "Untitled"}</span>
        <span class="when">${when}</span>
      </span>
      <span class="meta">${note}<span class="id">${shortId(session.id)}</span></span>
    </li>`;
  }

  #body(): TemplateResult {
    const listed = this._listed;
    if (listed.state === "asking") return html`<p class="empty">Looking for sessions…</p>`;
    if (listed.state === "refused") {
      return html`<p class="empty failed" role="alert">${chatError(listed.why).summary}</p>`;
    }
    const rows = this.#rows;
    if (rows.length === 0) {
      return html`<p class="empty">
        ${this._query.trim() ? "No session matches" : "No sessions in this folder yet"}
      </p>`;
    }
    const now = Date.now();
    return html`<ul id="rows" role="listbox" aria-label="Sessions">
      ${rows.map((s, i) => this.#row(s, i, now))}
    </ul>`;
  }

  protected override render(): TemplateResult {
    const forks = this.#options.forks;
    const rows = this.#rows;
    return html`<div class="scrim" @click=${() => this.#close()}></div>
      <section role="dialog" aria-modal="true" aria-labelledby="title">
        <header>
          <h1 id="title">Resume a session</h1>
          <span class="where">${this.agent}${this.folder ? html` · <code>${this.folder}</code>` : nothing}</span>
          <input
            id="query"
            placeholder="Search by title"
            spellcheck="false"
            autocomplete="off"
            role="combobox"
            aria-label="Search sessions"
            aria-expanded="true"
            aria-controls="rows"
            aria-activedescendant=${rows.length > 0 ? `row-${this._selected}` : nothing}
            .value=${this._query}
            @input=${(e: Event) => {
              this._query = (e.target as HTMLInputElement).value;
            }}
            @keydown=${(e: KeyboardEvent) => this.#keydown(e)}
          />
        </header>
        <div class="body">${this.#body()}</div>
        ${
          this.problem
            ? html`<p class="problem" role="alert">${chatError(this.problem).summary}</p>`
            : nothing
        }
        <footer aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> pick</span>
          <span><kbd>↵</kbd> resume</span>
          ${forks ? html`<span><kbd>Mod</kbd><kbd>↵</kbd> continue a copy</span>` : nothing}
          <span class="spacer"></span>
          <span><kbd>esc</kbd> back</span>
        </footer>
      </section>`;
  }

  static override styles = [
    chatTokens,
    scrollbarStyles,
    css`
      :host {
        position: fixed;
        inset: 0;
        z-index: 10;
        display: flex;
        justify-content: center;
        align-items: flex-start;
        padding: calc(48 * var(--px)) calc(16 * var(--px));
        color: var(--text);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
      }
      .problem {
        margin: 0;
        padding: calc(8 * var(--px)) calc(14 * var(--px));
        border-top: 1px solid var(--line);
        color: var(--fail);
      }
      .scrim {
        position: absolute;
        inset: 0;
        background: var(--scrim, rgba(8, 9, 11, 0.6));
      }
      section {
        position: relative;
        display: flex;
        flex-direction: column;
        width: min(100%, calc(600 * var(--px)));
        max-height: 100%;
        overflow: hidden;
        border: 1px solid var(--line-strong);
        border-radius: calc(12 * var(--px));
        background: var(--panel);
        box-shadow: 0 calc(20 * var(--px)) calc(50 * var(--px)) rgba(0, 0, 0, 0.35);
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: calc(8 * var(--px));
        padding: calc(12 * var(--px)) calc(14 * var(--px)) calc(10 * var(--px));
        border-bottom: 1px solid var(--line);
      }
      h1 {
        margin: 0;
        font-size: calc(13 * var(--px));
        font-weight: 600;
      }
      .where {
        min-width: 0;
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      code {
        font-family: var(--mono);
      }
      input {
        flex-basis: 100%;
        height: calc(30 * var(--px));
        padding: 0 calc(10 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--raised);
        color: var(--text);
        font: inherit;
        outline: none;
      }
      input:focus {
        border-color: var(--run);
      }
      .body {
        min-height: 0;
        overflow-y: auto;
      }
      ul {
        margin: 0;
        padding: calc(6 * var(--px));
        list-style: none;
      }
      .row {
        display: flex;
        flex-direction: column;
        padding: calc(8 * var(--px)) calc(10 * var(--px));
        border-radius: calc(6 * var(--px));
        cursor: pointer;
      }
      .row.selected {
        background: var(--select, var(--raised));
      }
      .line {
        display: flex;
        justify-content: space-between;
        gap: calc(12 * var(--px));
      }
      .title {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .title.untitled {
        color: var(--text-2);
        font-style: italic;
      }
      .when {
        flex: none;
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        gap: 0 calc(8 * var(--px));
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      .id {
        color: var(--text-3);
        font-family: var(--mono);
      }
      .open {
        color: var(--run);
      }
      .warning {
        color: var(--wait);
      }
      .empty {
        margin: 0;
        padding: calc(20 * var(--px));
        color: var(--text-2);
        text-align: center;
      }
      .empty.failed {
        color: var(--fail);
      }
      footer {
        display: flex;
        flex-wrap: wrap;
        gap: calc(16 * var(--px));
        padding: calc(8 * var(--px)) calc(14 * var(--px));
        border-top: 1px solid var(--line);
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      .spacer {
        flex: 1;
      }
      kbd {
        margin-right: calc(3 * var(--px));
        padding: 0 calc(4 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(4 * var(--px));
        background: var(--raised);
        font: calc(11 * var(--px)) var(--mono);
      }
    `,
  ];
}

if (!customElements.get("adroit-session-picker")) {
  customElements.define("adroit-session-picker", AdroitSessionPicker);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-session-picker": AdroitSessionPicker;
  }
}
