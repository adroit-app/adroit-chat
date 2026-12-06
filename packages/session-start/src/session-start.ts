import { chatTokens } from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import {
  ago,
  type FolderChoice,
  type FolderSuggestion,
  folderSuggestions,
  homePath,
  liveSession,
  nextSuggestion,
  type SessionChoice,
  type SessionList,
  type StartAgent,
  type StartChoice,
  type StartFields,
  sessionList,
  sessionSuggestions,
  shortId,
  startChoice,
  type Takeover,
} from "./model.ts";

/** How long the folder or command rests before the sessions there are asked for. */
const SETTLE_MS = 250;

/** How long a typed path rests before the folders that complete it are asked for. */
const COMPLETE_MS = 80;

/** The field whose suggestions are shown. */
type Suggesting = "session" | "folder";

/**
 * The form a session starts from: which agent, in which folder, continuing
 * which session. It starts nothing itself: Start is a `start` event carrying
 * the choice, for the host to start the session and say why when it cannot.
 */
export class AdroitSessionStart extends LitElement {
  static override properties = {
    agents: { attribute: false },
    defaults: { attribute: false },
    pickFolder: { attribute: false },
    listSessions: { attribute: false },
    showSession: { attribute: false },
    recentFolders: { attribute: false },
    listFolders: { attribute: false },
    completeFolder: { attribute: false },
    home: {},
    problem: {},
    starting: { type: Boolean },
    theme: { reflect: true },
    _fields: { state: true },
    _shown: { state: true },
    _sessions: { state: true },
    _forks: { state: true },
    _open: { state: true },
    _active: { state: true },
    _agentFolders: { state: true },
    _completions: { state: true },
    _folderEdited: { state: true },
  };

  /** The agents the host can start, in the order offered. */
  declare agents: StartAgent[];
  /** What the form starts with. */
  declare defaults: Partial<StartFields> | null;
  /** The system's folder chooser, from the folder written; without one the folder is written. */
  declare pickFolder: ((from: string) => Promise<string | null>) | null;
  /**
   * The sessions `agent` has in `cwd`, offered as the session to continue,
   * and whether the agent can continue a copy of one; a bare list is of an
   * agent that cannot. Without one the session is written.
   */
  declare listSessions:
    | ((
        agent: string,
        cwd: string,
        command: string | null,
      ) => Promise<SessionChoice[] | SessionList>)
    | null;
  /**
   * Brings forward the window that holds the session `choice` continues,
   * for a session listed as open; without one, picking it fills in its id.
   */
  declare showSession: ((choice: StartChoice) => void) | null;
  /** The folders the host started sessions in, offered under the folder field. */
  declare recentFolders: FolderChoice[];
  /**
   * The folders `agent` has sessions in, offered under the folder field;
   * without one only the recent folders are.
   */
  declare listFolders: ((agent: string, command: string | null) => Promise<FolderChoice[]>) | null;
  /** The folders that complete the last segment of `typed`, each a path ending in `/`. */
  declare completeFolder: ((typed: string) => Promise<string[]>) | null;
  /** The home folder, which a folder may be written from as `~`. */
  declare home: string | null;
  /** Why the session the host was asked for did not start. */
  declare problem: string | null;
  /** The host is starting the session. */
  declare starting: boolean;
  declare theme: "light" | "dark" | undefined;
  declare _fields: StartFields;
  /** What is missing, once Start was pressed without it. */
  declare _shown: string | null;
  /** The sessions the agent has in the folder, as last listed. */
  declare _sessions: SessionChoice[];
  /** The agent can continue a copy of a session, as last listed. */
  declare _forks: boolean;
  /** The field whose suggestions are shown, if any. */
  declare _open: Suggesting | null;
  /** The folders the agent has sessions in, as last listed. */
  declare _agentFolders: FolderChoice[];
  /** The folders that complete what is typed in the folder field, as last listed. */
  declare _completions: string[];
  /** The folder field was typed in since it was last focused. */
  declare _folderEdited: boolean;
  /** The suggestion the keyboard is on; -1 for none. */
  declare _active: number;
  /** What the sessions were last asked for, so a change asks again. */
  #asked: string | null = null;
  /** Counts the askings, so an answer to an earlier one is dropped. */
  #asking = 0;
  #settle: ReturnType<typeof setTimeout> | undefined;
  /** What the agent's folders were last asked for, so a change asks again. */
  #askedFolders: string | null = null;
  #askingFolders = 0;
  #settleFolders: ReturnType<typeof setTimeout> | undefined;
  /** What completions were last asked for. */
  #askedCompletion: string | null = null;
  #completing = 0;
  #settleCompletion: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.agents = [];
    this.defaults = null;
    this.pickFolder = null;
    this.listSessions = null;
    this._sessions = [];
    this._forks = false;
    this.showSession = null;
    this.recentFolders = [];
    this.listFolders = null;
    this.completeFolder = null;
    this.home = null;
    this._agentFolders = [];
    this._completions = [];
    this._folderEdited = false;
    this._open = null;
    this._active = -1;
    this.problem = null;
    this.starting = false;
    this.theme = undefined;
    this._fields = { agent: null, cwd: "", resume: "", command: "", takeover: "fork" };
    this._shown = null;
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("defaults") || changed.has("agents")) {
      const d = this.defaults ?? {};
      this._fields = {
        agent: d.agent ?? this._fields.agent ?? this.agents[0]?.id ?? null,
        cwd: d.cwd ?? this._fields.cwd,
        resume: d.resume ?? this._fields.resume,
        command: d.command ?? this._fields.command,
        takeover: d.takeover ?? this._fields.takeover,
      };
    }
    if (changed.has("listSessions")) this.#asked = null;
    if (changed.has("listFolders")) this.#askedFolders = null;
    if (changed.has("completeFolder")) this.#askedCompletion = null;
    this.#askForSessions();
    this.#askForFolders();
    this.#askForCompletions();
  }

  protected override updated(changed: Map<string, unknown>): void {
    if (changed.has("_active") && this._active >= 0 && this._open) {
      this.renderRoot
        .querySelector(`#${this._open}-${this._active}`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#settle);
    clearTimeout(this.#settleFolders);
    clearTimeout(this.#settleCompletion);
  }

  /** Asks for the folders the chosen agent has sessions in, once the choice rests. */
  #askForFolders(): void {
    const agent = this.agents.find((a) => a.id === this._fields.agent);
    const command = agent?.command ? this._fields.command.trim() || null : null;
    const list = this.listFolders;
    const wanted =
      list && agent && (!agent.command || command) ? JSON.stringify([agent.id, command]) : null;
    if (wanted === this.#askedFolders) return;
    this.#askedFolders = wanted;
    this.#askingFolders += 1;
    clearTimeout(this.#settleFolders);
    this._agentFolders = [];
    if (!list || !agent || wanted === null) return;
    const asking = this.#askingFolders;
    this.#settleFolders = setTimeout(() => {
      list(agent.id, command).then(
        (folders) => {
          if (asking === this.#askingFolders) this._agentFolders = folders;
        },
        () => {
          if (asking === this.#askingFolders) this._agentFolders = [];
        },
      );
    }, SETTLE_MS);
  }

  /** Asks for the folders that complete the path typed in the folder field. */
  #askForCompletions(): void {
    const typed = this._fields.cwd;
    const complete = this.completeFolder;
    const wanted =
      complete && this._folderEdited && (typed.startsWith("/") || typed.startsWith("~"))
        ? typed
        : null;
    if (wanted === this.#askedCompletion) return;
    this.#askedCompletion = wanted;
    this.#completing += 1;
    clearTimeout(this.#settleCompletion);
    if (!complete || wanted === null) {
      this._completions = [];
      return;
    }
    const asking = this.#completing;
    this.#settleCompletion = setTimeout(() => {
      complete(wanted).then(
        (paths) => {
          if (asking === this.#completing) this._completions = paths;
        },
        () => {
          if (asking === this.#completing) this._completions = [];
        },
      );
    }, COMPLETE_MS);
  }

  /**
   * Asks for the sessions of the agent and folder chosen, once they rest,
   * when the session field is shown and they changed since last asked. The
   * sessions of what was chosen before are dropped at once.
   */
  #askForSessions(): void {
    const agent = this.agents.find((a) => a.id === this._fields.agent);
    const cwd = this._fields.cwd.trim();
    const command = agent?.command ? this._fields.command.trim() || null : null;
    const list = this.listSessions;
    const wanted = list && agent?.resume && cwd ? JSON.stringify([agent.id, cwd, command]) : null;
    if (wanted === this.#asked) return;
    this.#asked = wanted;
    this.#asking += 1;
    clearTimeout(this.#settle);
    this._sessions = [];
    this._forks = false;
    this._active = -1;
    if (!list || !agent || wanted === null) return;
    const asking = this.#asking;
    this.#settle = setTimeout(() => {
      list(agent.id, cwd, command).then(
        (listed) => {
          if (asking !== this.#asking) return;
          const { sessions, forks } = sessionList(listed);
          this._sessions = sessions;
          this._forks = forks;
        },
        () => {
          if (asking === this.#asking) this._sessions = [];
        },
      );
    }, SETTLE_MS);
  }

  #pick(session: SessionChoice): void {
    this._open = null;
    this._active = -1;
    const { choice } = startChoice(this.agents, { ...this._fields, resume: session.id });
    if (session.open && this.showSession && choice) {
      this.showSession(choice);
      return;
    }
    this.#set({ resume: session.id, takeover: "fork" });
  }

  /**
   * Fills in the folder picked. A folder that completes a path stays open
   * on the folders inside it, for the next segment.
   */
  #pickFolder(folder: FolderSuggestion): void {
    this.#set({ cwd: folder.path });
    this._active = -1;
    if (folder.kind === "completion") {
      this._folderEdited = true;
      this._open = "folder";
    } else {
      this._open = null;
    }
  }

  #keydown<T>(e: KeyboardEvent, field: Suggesting, shown: T[], pick: (choice: T) => void): void {
    const open = this._open === field;
    const active = open ? shown[this._active] : undefined;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (shown.length === 0) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      this._active = nextSuggestion(open ? this._active : -1, step, shown.length);
      this._open = field;
    } else if (e.key === "Enter" && active) {
      // Enter picks the suggestion rather than sending the form.
      e.preventDefault();
      pick(active);
    } else if (e.key === "Escape" && open && shown.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      this._open = null;
      this._active = -1;
    }
  }

  #resumeField(label: string): TemplateResult {
    const shown = this.listSessions ? sessionSuggestions(this._sessions, this._fields.resume) : [];
    const open = this._open === "session" && shown.length > 0;
    const now = Date.now();
    return html`<div class="field">
      <label for="resume">${label}</label>
      <div class="combo">
        <input
          id="resume"
          name="resume"
          placeholder="Leave empty to start a new one"
          spellcheck="false"
          autocomplete="off"
          role=${this.listSessions ? "combobox" : nothing}
          aria-autocomplete=${this.listSessions ? "list" : nothing}
          aria-expanded=${this.listSessions ? (open ? "true" : "false") : nothing}
          aria-controls=${open ? "sessions" : nothing}
          aria-activedescendant=${open && this._active >= 0 ? `session-${this._active}` : nothing}
          .value=${this._fields.resume}
          @input=${(e: Event) => {
            this.#set({ resume: (e.target as HTMLInputElement).value, takeover: "fork" });
            this._open = "session";
            this._active = -1;
          }}
          @focus=${() => {
            this._open = "session";
          }}
          @blur=${() => {
            this._open = null;
            this._active = -1;
          }}
          @keydown=${(e: KeyboardEvent) => this.#keydown(e, "session", shown, (s) => this.#pick(s))}
        />
        ${
          open
            ? html`<ul id="sessions" class="suggestions" role="listbox" aria-label=${label}>
                ${shown.map(
                  (s, i) => html`<li
                    id="session-${i}"
                    role="option"
                    class="session ${i === this._active ? "active" : ""}"
                    aria-selected=${i === this._active ? "true" : "false"}
                    @mousedown=${(e: Event) => e.preventDefault()}
                    @click=${() => this.#pick(s)}
                  >
                    <span class="title ${s.title ? "" : "untitled"}">${s.title || "Untitled"}</span>
                    <span class="when">
                      ${s.open ? html`<span class="open">Open in another window</span>` : ago(s.updatedAt, now)}
                    </span>
                    <span class="id">${shortId(s.id)}</span>
                  </li>`,
                )}
              </ul>`
            : nothing
        }
      </div>
    </div>`;
  }

  /**
   * The warning for a session that may still run elsewhere, and, for an
   * agent that forks, the choice between a copy of it and the session itself.
   */
  #takeover(session: SessionChoice): TemplateResult {
    const when = ago(session.updatedAt, Date.now()) || "moments ago";
    const choose = (takeover: Takeover) => () => this.#set({ takeover });
    const chosen = this._fields.takeover ?? "fork";
    return html`<div class="takeover" role="group" aria-labelledby="takeover-note">
      <p id="takeover-note" class="note">
        This session changed ${when} and may still be running elsewhere, as in a terminal.
        Continuing it in two places at once corrupts it.
      </p>
      ${
        this._forks
          ? html`<label class="way">
                <input
                  type="radio"
                  name="takeover"
                  value="fork"
                  .checked=${chosen === "fork"}
                  @change=${choose("fork")}
                />
                <span class="what">
                  <span class="name">Fork and continue</span>
                  <span class="hint">Continue a copy here; the session stays as it is</span>
                </span>
              </label>
              <label class="way">
                <input
                  type="radio"
                  name="takeover"
                  value="resume"
                  .checked=${chosen === "resume"}
                  @change=${choose("resume")}
                />
                <span class="what">
                  <span class="name">Continue anyway</span>
                  <span class="hint">Only once it has stopped where it was running</span>
                </span>
              </label>`
          : nothing
      }
    </div>`;
  }

  #folderField(): TemplateResult {
    const offers = Boolean(this.listFolders || this.completeFolder || this.recentFolders.length);
    const shown = offers
      ? folderSuggestions({
          recent: this.recentFolders,
          sessions: this._agentFolders,
          completions: this._completions,
          typed: this._fields.cwd,
          edited: this._folderEdited,
          home: this.home,
        })
      : [];
    const open = this._open === "folder" && shown.length > 0;
    const now = Date.now();
    const agentLabel = (id: string | null) => this.agents.find((a) => a.id === id)?.label ?? id;
    return html`<div class="field">
      <label for="cwd">Folder</label>
      <div class="row">
        <div class="combo">
          <input
            id="cwd"
            name="cwd"
            spellcheck="false"
            autocomplete="off"
            role=${offers ? "combobox" : nothing}
            aria-autocomplete=${offers ? "list" : nothing}
            aria-expanded=${offers ? (open ? "true" : "false") : nothing}
            aria-controls=${open ? "folders" : nothing}
            aria-activedescendant=${open && this._active >= 0 ? `folder-${this._active}` : nothing}
            .value=${this._fields.cwd}
            @input=${(e: Event) => {
              this.#set({ cwd: (e.target as HTMLInputElement).value });
              this._folderEdited = true;
              this._open = "folder";
              this._active = -1;
            }}
            @focus=${() => {
              this._folderEdited = false;
              this._open = "folder";
            }}
            @blur=${() => {
              this._open = null;
              this._active = -1;
            }}
            @keydown=${(e: KeyboardEvent) =>
              this.#keydown(e, "folder", shown, (f) => this.#pickFolder(f))}
          />
          ${
            open
              ? html`<ul id="folders" class="suggestions" role="listbox" aria-label="Folder">
                  ${shown.map(
                    (f, i) => html`<li
                      id="folder-${i}"
                      role="option"
                      class="folder ${f.kind} ${i === this._active ? "active" : ""}"
                      aria-selected=${i === this._active ? "true" : "false"}
                      @mousedown=${(e: Event) => e.preventDefault()}
                      @click=${() => this.#pickFolder(f)}
                    >
                      <span class="path">${homePath(f.path, this.home)}</span>
                      <span class="by">
                        ${f.kind === "recent" ? agentLabel(f.agent) : f.kind === "sessions" ? "Sessions here" : ""}
                      </span>
                      <span class="when">${ago(f.usedAt, now)}</span>
                    </li>`,
                  )}
                </ul>`
              : nothing
          }
        </div>
        ${
          this.pickFolder
            ? html`<button type="button" class="choose" @click=${() => void this.#choose()}>Choose…</button>`
            : nothing
        }
      </div>
    </div>`;
  }

  #set(fields: Partial<StartFields>): void {
    this._fields = { ...this._fields, ...fields };
    this._shown = null;
  }

  /** Starts the session the form is filled in for, or says what is missing. */
  submit(): void {
    if (this.starting) return;
    const live = liveSession(this._sessions, this._fields.resume);
    const { choice, problem } = startChoice(
      this.agents,
      this._fields,
      this._forks && live !== null,
    );
    this._shown = problem;
    if (!choice) return;
    this.dispatchEvent(
      new CustomEvent<StartChoice>("start", { detail: choice, bubbles: true, composed: true }),
    );
  }

  async #choose(): Promise<void> {
    const folder = await this.pickFolder?.(this._fields.cwd);
    if (folder) this.#set({ cwd: folder });
  }

  protected override render(): TemplateResult {
    const agent = this.agents.find((a) => a.id === this._fields.agent);
    const said = this._shown ?? this.problem;
    const live = agent?.resume ? liveSession(this._sessions, this._fields.resume) : null;
    return html`<form
      @submit=${(e: Event) => {
        e.preventDefault();
        this.submit();
      }}
    >
      <h1>New session</h1>
      <fieldset class="agents" role="radiogroup" aria-label="Agent">
        ${this.agents.map(
          (a) => html`<button
            type="button"
            role="radio"
            class="agent ${a.id === agent?.id ? "chosen" : ""}"
            aria-checked=${a.id === agent?.id ? "true" : "false"}
            @click=${() => this.#set({ agent: a.id })}
          >
            <span class="name">${a.label}</span>
            ${a.description ? html`<span class="description">${a.description}</span>` : nothing}
          </button>`,
        )}
      </fieldset>
      ${
        agent?.command
          ? html`<label class="field">
              <span>Command</span>
              <input
                name="command"
                placeholder="gemini --experimental-acp"
                spellcheck="false"
                .value=${this._fields.command}
                @input=${(e: Event) => this.#set({ command: (e.target as HTMLInputElement).value })}
              />
            </label>`
          : nothing
      }
      ${this.#folderField()}
      ${agent?.resume ? this.#resumeField(agent.resume) : nothing}
      ${live ? this.#takeover(live) : nothing}
      <div class="foot">
        ${said ? html`<p class="problem" role="alert">${said}</p>` : html`<span></span>`}
        <button type="submit" class="start" ?disabled=${this.starting}>
          ${this.starting ? "Starting…" : "Start"}
        </button>
      </div>
    </form>`;
  }

  static override styles = [
    chatTokens,
    css`
      :host {
        display: grid;
        place-items: center;
        min-height: 100%;
        background: var(--ground);
        color: var(--text);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
      }
      form {
        display: flex;
        flex-direction: column;
        gap: calc(14 * var(--px));
        width: min(calc(520 * var(--px)), calc(100% - 48 * var(--px)));
        padding: calc(24 * var(--px)) 0;
      }
      h1 {
        margin: 0;
        font-size: calc(20 * var(--px));
        font-weight: 600;
      }
      .agents {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(calc(150 * var(--px)), 1fr));
        gap: calc(8 * var(--px));
        margin: 0;
        padding: 0;
        border: none;
      }
      .agent {
        display: flex;
        flex-direction: column;
        gap: calc(2 * var(--px));
        padding: calc(10 * var(--px)) calc(12 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(8 * var(--px));
        background: var(--panel);
        color: var(--text);
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .agent:hover {
        background: var(--raised);
      }
      .agent.chosen {
        border-color: var(--run);
        background: var(--run-tint);
      }
      .agent .name {
        font-weight: 600;
      }
      .agent .description {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: calc(4 * var(--px));
      }
      .field > span,
      .field > label {
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      .combo {
        position: relative;
        display: flex;
        flex-direction: column;
      }
      .suggestions {
        position: absolute;
        top: calc(100% + 4 * var(--px));
        left: 0;
        right: 0;
        z-index: 1;
        max-height: calc(240 * var(--px));
        overflow-y: auto;
        margin: 0;
        padding: calc(4 * var(--px));
        list-style: none;
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--panel);
        box-shadow: 0 calc(6 * var(--px)) calc(18 * var(--px)) rgb(0 0 0 / 0.25);
      }
      .session {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: baseline;
        gap: calc(10 * var(--px));
        padding: calc(5 * var(--px)) calc(8 * var(--px));
        border-radius: calc(4 * var(--px));
        cursor: pointer;
      }
      .session:hover,
      .session.active,
      .folder:hover,
      .folder.active {
        background: var(--run-tint);
      }
      .folder {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: baseline;
        gap: calc(10 * var(--px));
        padding: calc(5 * var(--px)) calc(8 * var(--px));
        border-radius: calc(4 * var(--px));
        cursor: pointer;
      }
      .folder .path {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font: calc(12.5 * var(--px)) var(--mono);
      }
      .folder .by,
      .folder .when {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .session .title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .session .title.untitled {
        color: var(--text-3);
        font-style: italic;
      }
      .session .when {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .session .open {
        color: var(--run);
      }
      .session .id {
        color: var(--text-4);
        font: calc(11.5 * var(--px)) var(--mono);
      }
      .row {
        display: flex;
        gap: calc(6 * var(--px));
      }
      .row .combo {
        flex: 1;
      }
      input {
        min-width: 0;
        height: calc(30 * var(--px));
        padding: 0 calc(8 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--panel);
        color: var(--text);
        font: calc(12.5 * var(--px)) var(--mono);
      }
      input::placeholder {
        color: var(--text-4);
        font-family: var(--sans);
      }
      button:focus-visible,
      input:focus-visible {
        outline: 2px solid var(--run);
        outline-offset: 1px;
      }
      .choose {
        padding: 0 calc(12 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--raised);
        color: var(--text);
        font: inherit;
        cursor: pointer;
      }
      .foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: calc(12 * var(--px));
        margin-top: calc(4 * var(--px));
      }
      .problem {
        margin: 0;
        color: var(--fail);
      }
      .takeover {
        display: flex;
        flex-direction: column;
        gap: calc(6 * var(--px));
        padding: calc(10 * var(--px)) calc(12 * var(--px));
        border: 1px solid var(--wait);
        border-radius: calc(8 * var(--px));
        background: var(--wait-tint-soft);
      }
      .takeover .note {
        margin: 0;
        color: var(--text);
      }
      .way {
        display: flex;
        align-items: flex-start;
        gap: calc(8 * var(--px));
        cursor: pointer;
      }
      .way input {
        height: auto;
        padding: 0;
        border: none;
        background: none;
        margin: calc(3 * var(--px)) 0 0;
        accent-color: var(--run);
      }
      .way .what {
        display: flex;
        flex-direction: column;
      }
      .way .name {
        font-weight: 600;
      }
      .way .hint {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .start {
        padding: calc(6 * var(--px)) calc(20 * var(--px));
        border: none;
        border-radius: calc(6 * var(--px));
        background: var(--run);
        color: white;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      .start:disabled {
        opacity: 0.6;
        cursor: default;
      }
    `,
  ];
}

if (!customElements.get("adroit-session-start")) {
  customElements.define("adroit-session-start", AdroitSessionStart);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-session-start": AdroitSessionStart;
  }
}
