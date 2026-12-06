import { chatTokens, chordLabel, chordOf, defaultKeymap } from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import {
  type Field,
  type Problem,
  problemsAt,
  SECTIONS,
  type Settings,
  settingAt,
  withSetting,
} from "./model.ts";

/** What the About section says of the app, as its host knows it. */
export interface About {
  name: string;
  version: string;
  tagline?: string;
  /** The agent the window runs, and the ACP it speaks; none before the session says. */
  agent?: string | null;
  /** The folder the settings are kept in, to reveal. */
  folder?: string | null;
  icon?: string | null;
  links?: Array<{ label: string; url: string }>;
  copyright?: string;
}

/** The About section's id: the last in the list, there when the host gives `about`. */
export const ABOUT = "about";

/**
 * The Preferences window's page: every setting of `settings.json`, in
 * sections, with the problems the host found in the file beside them. It
 * edits nothing itself: each change is a `settings-change` event carrying the
 * whole settings, for the host to save and give back.
 */
export class AdroitPreferences extends LitElement {
  static override properties = {
    settings: { attribute: false },
    problems: { attribute: false },
    path: {},
    about: { attribute: false },
    theme: { reflect: true },
    _section: { state: true },
    _recording: { state: true },
  };

  /** The settings as the file holds them. */
  declare settings: Settings;
  /** What does not hold in the file. */
  declare problems: Problem[];
  /** Where the file is, to say so. */
  declare path: string | null;
  /** What About says; without it there is no About. */
  declare about: About | null;
  declare theme: "light" | "dark" | undefined;
  declare _section: string;
  /** The key field recording a chord, by its action. */
  declare _recording: string | null;

  constructor() {
    super();
    this.settings = {};
    this.problems = [];
    this.path = null;
    this.about = null;
    this.theme = undefined;
    this._section = SECTIONS[0]?.id ?? "";
    this._recording = null;
  }

  /** Shows the section `id`. */
  show(id: string): void {
    this._section = id;
  }

  #change(path: string[], value: unknown, fallback: unknown): void {
    const settings = withSetting(this.settings, path, value, fallback);
    this.settings = settings;
    this.dispatchEvent(
      new CustomEvent<{ settings: Settings }>("settings-change", {
        detail: { settings },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override render(): TemplateResult {
    const about = this._section === ABOUT ? this.about : null;
    const section = about ? null : (SECTIONS.find((s) => s.id === this._section) ?? SECTIONS[0]);
    const known = SECTIONS.flatMap((s) => s.fields.map((f) => f.path));
    const elsewhere = this.problems.filter(
      (p) => !known.some((path) => problemsAt([p], path).length > 0),
    );
    return html`<div class="page">
      <nav aria-label="Sections">
        ${SECTIONS.map(
          (s) => html`<button
            class=${s.id === section?.id ? "active" : ""}
            aria-current=${s.id === section?.id ? "page" : "false"}
            @click=${() => this.show(s.id)}
          >
            ${s.title}${
              s.fields.some((f) => problemsAt(this.problems, f.path).length > 0)
                ? html`<span class="dot" title="A setting here has a problem"></span>`
                : nothing
            }
          </button>`,
        )}
        <span class="spacer"></span>
        ${
          this.about
            ? html`<button
                class=${this._section === ABOUT ? "active" : ""}
                aria-current=${this._section === ABOUT ? "page" : "false"}
                @click=${() => this.show(ABOUT)}
              >
                About
              </button>`
            : nothing
        }
        ${this.path ? html`<p class="file" title=${this.path}>Kept in settings.json, which can be edited by hand too.</p>` : nothing}
      </nav>
      <main>
        ${about ? this.#about(about) : nothing}
        ${
          !about && elsewhere.length > 0
            ? html`<div class="banner" role="alert">
                <strong>settings.json has problems; the settings they are in take their defaults.</strong>
                <ul>
                  ${elsewhere.map((p) => html`<li><code>${p.path || "(the file)"}</code> ${p.message}</li>`)}
                </ul>
              </div>`
            : nothing
        }
        ${
          section
            ? html`<h1>${section.title}</h1>
              ${section.fields.map((field) => this.#field(field))}`
            : nothing
        }
      </main>
    </div>`;
  }

  /** The app, the agent it runs, where its settings are kept, and where to read more. */
  #about(about: About): TemplateResult {
    const send = (type: string, detail: object) =>
      this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    return html`<section class="about">
      ${about.icon ? html`<img class="icon" src=${about.icon} alt="" />` : nothing}
      <h1>${about.name}</h1>
      <p class="version">Version ${about.version}</p>
      ${about.tagline ? html`<p class="tagline">${about.tagline}</p>` : nothing}
      ${about.agent ? html`<p class="agent">Runs ${about.agent}</p>` : nothing}
      ${
        about.folder
          ? html`<div class="folder">
              <span class="label">Settings folder</span>
              <div class="row">
                <input type="text" readonly .value=${about.folder} />
                <button @click=${() => send("reveal-folder", { path: about.folder })}>Show in folder</button>
              </div>
            </div>`
          : nothing
      }
      ${
        about.links?.length
          ? html`<div class="links">
              ${about.links.map(
                (link) =>
                  html`<button @click=${() => send("open-link", { url: link.url })}>${link.label}</button>`,
              )}
            </div>`
          : nothing
      }
      ${about.copyright ? html`<p class="copyright">${about.copyright}</p>` : nothing}
    </section>`;
  }

  #field(field: Field): TemplateResult {
    const problems = problemsAt(this.problems, field.path);
    return html`<div class="field ${problems.length > 0 ? "invalid" : ""}">
      <div class="what">
        <label for=${field.path.join(".")}>${field.label}</label>
        ${field.description ? html`<p>${field.description}</p>` : nothing}
        ${problems.map((p) => html`<p class="problem">${p.message}</p>`)}
      </div>
      <div class="control">${this.#control(field)}</div>
    </div>`;
  }

  #control(field: Field): unknown {
    const id = field.path.join(".");
    const value = settingAt(this.settings, field.path);
    switch (field.kind) {
      case "choice": {
        const current = typeof value === "string" ? value : (field.default ?? "");
        return html`<select
          id=${id}
          @change=${(e: Event) =>
            this.#change(field.path, (e.target as HTMLSelectElement).value, field.default)}
        >
          ${field.options.map(
            (o) =>
              html`<option value=${o.value} ?selected=${o.value === current}>${o.label}</option>`,
          )}
        </select>`;
      }
      case "toggle":
        return html`<input
          id=${id}
          type="checkbox"
          role="switch"
          .checked=${typeof value === "boolean" ? value : field.default}
          @change=${(e: Event) =>
            this.#change(field.path, (e.target as HTMLInputElement).checked, field.default)}
        />`;
      case "scale": {
        const scale = typeof value === "number" ? value : field.default;
        return html`<span class="scale">
          <input
            id=${id}
            type="range"
            min=${field.min}
            max=${field.max}
            step=${field.step}
            .value=${String(scale)}
            @change=${(e: Event) =>
              this.#change(
                field.path,
                Math.round(Number((e.target as HTMLInputElement).value) * 10) / 10,
                field.default,
              )}
          />
          <output for=${id}>${Math.round(scale * 100)}%</output>
        </span>`;
      }
      case "number": {
        const number = typeof value === "number" ? value : field.default;
        return html`<span class="number">
          <input
            id=${id}
            type="number"
            min=${field.min}
            max=${field.max}
            step=${field.step}
            .value=${String(number)}
            @change=${(e: Event) => {
              const next = Number((e.target as HTMLInputElement).value);
              this.#change(field.path, Number.isFinite(next) ? next : undefined, field.default);
            }}
          />
          <span>${field.unit}</span>
        </span>`;
      }
      case "text":
        return html`<input
          id=${id}
          type="text"
          placeholder=${field.placeholder}
          .value=${typeof value === "string" ? value : ""}
          @change=${(e: Event) =>
            this.#change(field.path, (e.target as HTMLInputElement).value.trim(), undefined)}
        />`;
      case "keys":
        return this.#keys(field);
    }
  }

  /** A key field: its chords, each removable, and one recorded from the keys pressed. */
  #keys(field: Extract<Field, { kind: "keys" }>): TemplateResult {
    const fallback = defaultKeymap()[field.action];
    const value = settingAt(this.settings, field.path);
    const chords = Array.isArray(value) ? (value as string[]) : fallback;
    const set = (next: string[]) => this.#change(field.path, next, fallback);
    const recording = this._recording === field.action;
    return html`<span class="keys" id=${field.path.join(".")}>
      ${chords.map(
        (chord, n) => html`<span class="chord"
          ><kbd>${chordLabel(chord)}</kbd
          ><button
            class="remove"
            title="Remove ${chordLabel(chord)}"
            aria-label="Remove ${chordLabel(chord)}"
            @click=${() => set(chords.filter((_, i) => i !== n))}
          >×</button></span
        >`,
      )}
      <button
        class="record ${recording ? "on" : ""}"
        @click=${() => {
          this._recording = recording ? null : field.action;
        }}
        @blur=${() => {
          if (this._recording === field.action) this._recording = null;
        }}
        @keydown=${(e: KeyboardEvent) => {
          if (!recording) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
            this._recording = null;
            return;
          }
          const chord = chordOf(e);
          if (!chord) return;
          this._recording = null;
          if (!chords.includes(chord)) set([...chords, chord]);
        }}
      >
        ${recording ? "Press the keys… (Esc cancels)" : "Add keys"}
      </button>
      ${
        Array.isArray(value)
          ? html`<button class="reset" title="Back to the default keys" @click=${() => set(fallback)}>
              Default
            </button>`
          : nothing
      }
    </span>`;
  }

  static override styles = [
    chatTokens,
    css`
      :host {
        display: block;
        height: 100%;
        background: var(--ground);
        color: var(--text);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
      }
      .page {
        display: grid;
        grid-template-columns: calc(170 * var(--px)) minmax(0, 1fr);
        height: 100%;
      }
      nav {
        display: flex;
        flex-direction: column;
        gap: calc(2 * var(--px));
        padding: calc(20 * var(--px)) calc(10 * var(--px));
        border-right: 1px solid var(--line);
        background: var(--panel);
        overflow-y: auto;
      }
      nav button {
        display: flex;
        align-items: center;
        gap: calc(6 * var(--px));
        padding: calc(6 * var(--px)) calc(10 * var(--px));
        border: none;
        border-radius: calc(6 * var(--px));
        background: transparent;
        color: var(--text-2);
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      nav button:hover {
        color: var(--text);
        background: var(--raised);
      }
      nav button.active {
        color: var(--text);
        background: var(--select);
        font-weight: 600;
      }
      nav button:focus-visible,
      select:focus-visible,
      input:focus-visible,
      .keys button:focus-visible {
        outline: 2px solid var(--run);
        outline-offset: 1px;
      }
      .dot {
        width: calc(6 * var(--px));
        height: calc(6 * var(--px));
        border-radius: 999px;
        background: var(--fail);
      }
      .spacer {
        flex: 1;
      }
      .file {
        margin: 0;
        padding: 0 calc(10 * var(--px));
        color: var(--text-3);
        font-size: calc(11 * var(--px));
      }
      main {
        overflow-y: auto;
        padding: calc(8 * var(--px)) calc(32 * var(--px)) calc(32 * var(--px));
        max-width: calc(640 * var(--px));
      }
      h1 {
        margin: calc(16 * var(--px)) 0 calc(8 * var(--px));
        font-size: calc(17 * var(--px));
        font-weight: 600;
      }
      .about {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: calc(6 * var(--px));
        padding-top: calc(32 * var(--px));
        text-align: center;
      }
      .about .icon {
        width: calc(96 * var(--px));
        height: calc(96 * var(--px));
      }
      .about h1 {
        margin: calc(4 * var(--px)) 0 0;
        font-size: calc(22 * var(--px));
      }
      .about p {
        margin: 0;
      }
      .about .version,
      .about .agent {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .about .tagline {
        margin: calc(4 * var(--px)) 0;
        color: var(--text-2);
      }
      .about .folder {
        width: 100%;
        max-width: calc(440 * var(--px));
        margin-top: calc(16 * var(--px));
        text-align: left;
      }
      .about .folder .label {
        color: var(--text-3);
        font-size: calc(11 * var(--px));
      }
      .about .folder .row {
        display: flex;
        gap: calc(6 * var(--px));
        margin-top: calc(4 * var(--px));
      }
      .about .folder input {
        flex: 1;
        min-width: 0;
        padding: calc(4 * var(--px)) calc(8 * var(--px));
        border: 1px solid var(--line);
        border-radius: calc(6 * var(--px));
        background: var(--panel);
        color: var(--text-2);
        font: calc(12 * var(--px)) var(--mono);
      }
      .about button {
        padding: calc(4 * var(--px)) calc(12 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--raised);
        color: var(--text);
        font: inherit;
        cursor: pointer;
      }
      .about button:hover {
        border-color: var(--run);
      }
      .about .links {
        display: flex;
        gap: calc(8 * var(--px));
        margin-top: calc(16 * var(--px));
      }
      .about .copyright {
        margin-top: calc(24 * var(--px));
        color: var(--text-4);
        font-size: calc(11 * var(--px));
      }
      .field {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: calc(16 * var(--px));
        align-items: center;
        padding: calc(12 * var(--px)) 0;
        border-bottom: 1px solid var(--line);
      }
      .what label {
        font-weight: 500;
      }
      .what p {
        margin: calc(2 * var(--px)) 0 0;
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .what p.problem,
      .banner {
        color: var(--fail);
      }
      .field.invalid .control {
        outline: 1px solid var(--fail);
        outline-offset: calc(3 * var(--px));
        border-radius: calc(4 * var(--px));
      }
      .banner {
        margin-top: calc(16 * var(--px));
        padding: calc(10 * var(--px)) calc(12 * var(--px));
        border: 1px solid var(--fail);
        border-radius: calc(8 * var(--px));
        background: var(--fail-tint);
      }
      .banner ul {
        margin: calc(6 * var(--px)) 0 0;
        padding-left: calc(18 * var(--px));
      }
      .number {
        display: inline-flex;
        align-items: center;
        gap: calc(6 * var(--px));
        color: var(--text-2);
      }
      .number input {
        width: calc(90 * var(--px));
        padding: calc(5 * var(--px)) calc(8 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--panel);
        color: var(--text);
        font: inherit;
      }
      select,
      input[type="text"] {
        min-width: calc(200 * var(--px));
        padding: calc(5 * var(--px)) calc(8 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--panel);
        color: var(--text);
        font: inherit;
      }
      input[type="checkbox"] {
        width: calc(16 * var(--px));
        height: calc(16 * var(--px));
        accent-color: var(--run);
      }
      .scale {
        display: inline-flex;
        align-items: center;
        gap: calc(8 * var(--px));
      }
      .scale input {
        accent-color: var(--run);
      }
      output {
        min-width: calc(40 * var(--px));
        color: var(--text-2);
        font-variant-numeric: tabular-nums;
        text-align: right;
      }
      .keys {
        display: inline-flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: calc(6 * var(--px));
        max-width: calc(320 * var(--px));
      }
      .chord {
        display: inline-flex;
        align-items: center;
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--panel);
      }
      kbd {
        padding: calc(2 * var(--px)) calc(6 * var(--px));
        font: calc(12 * var(--px)) var(--mono);
      }
      .keys button {
        border: none;
        background: transparent;
        color: var(--text-2);
        font: inherit;
        cursor: pointer;
      }
      .remove {
        padding: 0 calc(6 * var(--px));
        font-size: calc(14 * var(--px));
      }
      .remove:hover {
        color: var(--fail);
      }
      .keys .record,
      .keys .reset {
        padding: calc(2 * var(--px)) calc(8 * var(--px));
        border: 1px dashed var(--line-strong);
        border-radius: calc(6 * var(--px));
      }
      .keys .record.on {
        border-style: solid;
        border-color: var(--run);
        color: var(--run);
        background: var(--run-tint-soft);
      }
    `,
  ];
}

if (!customElements.get("adroit-preferences")) {
  customElements.define("adroit-preferences", AdroitPreferences);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-preferences": AdroitPreferences;
  }
}
