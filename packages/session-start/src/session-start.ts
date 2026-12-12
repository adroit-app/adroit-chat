import { type ChatError, chatError, errorDetails } from "@adroit-app/chat-core";
import { chatTokens } from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import {
  activeFolder,
  agentKind,
  ago,
  continuesSessions,
  type FolderChoice,
  type FolderGroup,
  type FolderSuggestion,
  filteredChoice,
  folderGroups,
  folderHeading,
  folderName,
  folderParent,
  folderSessionCount,
  groupTitle,
  homePath,
  isPath,
  type Listing,
  nextSuggestion,
  offeredGroups,
  preselectedAgent,
  refusals,
  type SessionAction,
  type SessionChoice,
  type SessionList,
  type SessionPick,
  type SessionRow,
  type ShownGroup,
  type StartAgent,
  type StartChoice,
  type StartFields,
  sessionCount,
  sessionList,
  sessionRows,
  shortId,
  startChoice,
  startError,
} from "./model.ts";

/** How long the folder or command rests before the sessions there are asked for. */
const SETTLE_MS = 250;

/** How long a typed path rests before the folders that complete it are asked for. */
const COMPLETE_MS = 80;

const ACTION_LABELS: Record<SessionAction, string> = {
  show: "Show window",
  fork: "Fork and continue",
  continue: "Continue",
};

/**
 * The form a session starts from: the folder on one side, and on the other
 * the agent a new session runs and the sessions every agent has in that
 * folder. It starts nothing itself: a start is a `start` event carrying the
 * choice, for the host to start the session and say why when it cannot.
 */
export class AdroitSessionStart extends LitElement {
  static override properties = {
    agents: { attribute: false },
    defaults: { attribute: false },
    pickFolder: { attribute: false },
    listSessions: { attribute: false },
    showSession: { attribute: false },
    defaultAgent: {},
    recentFolders: { attribute: false },
    folderSources: { attribute: false },
    listFolders: { attribute: false },
    completeFolder: { attribute: false },
    home: {},
    problem: {},
    starting: { type: Boolean },
    theme: { reflect: true },
    _fields: { state: true },
    _shown: { state: true },
    _listings: { state: true },
    _filter: { state: true },
    _agentFolders: { state: true },
    _sourceGroups: { state: true },
    _completions: { state: true },
  };

  /** The agents the host can start, in the order offered. */
  declare agents: StartAgent[];
  /**
   * The agent to start on when the host chose none and no session started
   * lately with one that is offered.
   */
  declare defaultAgent: string | null;
  /** What the form starts with; `resume` names a session of `agent` to offer first. */
  declare defaults: Partial<StartFields> | null;
  /** The system's folder chooser, from the folder chosen; refused with why when it could not open. */
  declare pickFolder: ((from: string) => Promise<string | null>) | null;
  /**
   * The sessions `agent` has in `cwd`, and whether the agent can continue a
   * copy of one; a bare list is of an agent that cannot. Asked of every
   * agent offered, each time the folder changes.
   */
  declare listSessions:
    | ((
        agent: string,
        cwd: string,
        command: string | null,
      ) => Promise<SessionChoice[] | SessionList>)
    | null;
  /** Brings forward the window that holds the session `choice` continues. */
  declare showSession: ((choice: StartChoice) => void) | null;
  /**
   * The folders the host started sessions in, latest first; the agent the
   * latest started with is the one the form starts on. A recent group of
   * `folderSources` takes their place, and takes when and by which agent
   * from them.
   */
  declare recentFolders: FolderChoice[];
  /**
   * The folders the sources offer, a group per source. Asked for once each
   * time it is given, since a source may run a command.
   */
  declare folderSources: (() => Promise<FolderGroup[]>) | null;
  /**
   * The folders `agent` has sessions in, offered last: a list, or a group
   * whose `failure` says why it lists none.
   */
  declare listFolders:
    | ((agent: string, command: string | null) => Promise<FolderChoice[] | FolderGroup>)
    | null;
  /** The folders that complete the last segment of `typed`, each a path ending in `/`. */
  declare completeFolder: ((typed: string) => Promise<string[]>) | null;
  /** The home folder, which a folder may be written from as `~`. */
  declare home: string | null;
  /** Why the session the host was asked for did not start. */
  declare problem: unknown;
  /** The host is starting the session. */
  declare starting: boolean;
  declare theme: "light" | "dark" | undefined;
  declare _fields: StartFields;
  /** What is missing, once a start was asked for without it, or why the folder chooser did not open. */
  declare _shown: string | null;
  /** Each agent's sessions in the chosen folder, as last listed. */
  declare _listings: ReadonlyMap<string, Listing>;
  /** What is typed in the folder filter. */
  declare _filter: string;
  /** The folders the agent has sessions in, as last listed. */
  declare _agentFolders: FolderChoice[] | FolderGroup;
  /** The folders the sources offer, once listed. */
  declare _sourceGroups: FolderGroup[];
  /** The folders that complete the typed path, as last listed. */
  declare _completions: string[];
  /** The session the form was opened to continue, with its agent. */
  #named: { agent: string; id: string } | null = null;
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
  #askingSources = 0;
  /** The user picked an agent, which then stays as what the host gives changes. */
  #agentPicked = false;

  constructor() {
    super();
    this.agents = [];
    this.defaults = null;
    this.pickFolder = null;
    this.listSessions = null;
    this.showSession = null;
    this.defaultAgent = null;
    this.recentFolders = [];
    this.folderSources = null;
    this.listFolders = null;
    this.completeFolder = null;
    this.home = null;
    this.problem = null;
    this.starting = false;
    this.theme = undefined;
    this._fields = { agent: null, cwd: "", resume: "", command: "" };
    this._shown = null;
    this._listings = new Map();
    this._filter = "";
    this._agentFolders = [];
    this._sourceGroups = [];
    this._completions = [];
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (
      changed.has("defaults") ||
      changed.has("agents") ||
      changed.has("recentFolders") ||
      changed.has("defaultAgent")
    ) {
      const d = this.defaults ?? {};
      this._fields = {
        agent: preselectedAgent(this.agents, {
          chosen: (this.#agentPicked ? this._fields.agent : null) ?? d.agent,
          recent: this.recentFolders,
          defaultAgent: this.defaultAgent,
        }),
        cwd: d.cwd ?? this._fields.cwd,
        resume: d.resume ?? this._fields.resume,
        command: d.command ?? this._fields.command,
      };
      if (changed.has("defaults")) {
        const owner = d.agent ?? this._fields.agent;
        const id = d.resume?.trim();
        this.#named = owner && id ? { agent: owner, id } : null;
      }
    }
    if (changed.has("listSessions")) this.#asked = null;
    if (changed.has("listFolders")) this.#askedFolders = null;
    if (changed.has("completeFolder")) this.#askedCompletion = null;
    if (changed.has("folderSources")) this.#askForSources();
    this.#askForSessions();
    this.#askForFolders();
    this.#askForCompletions();
  }

  protected override firstUpdated(): void {
    this.renderRoot.querySelector<HTMLInputElement>("#filter")?.focus();
  }

  protected override updated(changed: Map<string, unknown>): void {
    if (changed.has("_fields") || changed.has("_filter")) {
      this.renderRoot.querySelector(".folder.active")?.scrollIntoView({ block: "nearest" });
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

  #askForSources(): void {
    this.#askingSources += 1;
    this._sourceGroups = [];
    const list = this.folderSources;
    if (!list) return;
    const asking = this.#askingSources;
    list().then(
      (groups) => {
        if (asking === this.#askingSources) this._sourceGroups = groups;
      },
      () => {
        if (asking === this.#askingSources) this._sourceGroups = [];
      },
    );
  }

  /** Asks for the folders that complete the path typed in the filter. */
  #askForCompletions(): void {
    const typed = this._filter.trim();
    const complete = this.completeFolder;
    const wanted = complete && isPath(typed) ? typed : null;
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
   * Asks every agent that has sessions for those in the chosen folder, once
   * the folder rests, each answer standing on its own. What was listed for
   * the folder before is dropped at once.
   */
  #askForSessions(): void {
    const cwd = this._fields.cwd.trim();
    const list = this.listSessions;
    const asked = this.agents
      .filter(continuesSessions)
      .map((agent) => ({
        agent,
        command: agent.command ? this._fields.command.trim() || null : null,
      }))
      .filter(({ agent, command }) => !agent.command || command);
    const wanted =
      list && cwd
        ? JSON.stringify([cwd, asked.map(({ agent, command }) => [agent.id, command])])
        : null;
    if (wanted === this.#asked) return;
    this.#asked = wanted;
    this.#asking += 1;
    clearTimeout(this.#settle);
    if (!list || wanted === null) {
      this._listings = new Map();
      return;
    }
    this._listings = new Map(asked.map(({ agent }) => [agent.id, { state: "asking" } as Listing]));
    const asking = this.#asking;
    const answer = (agent: string, listing: Listing) => {
      if (asking === this.#asking) this._listings = new Map(this._listings).set(agent, listing);
    };
    this.#settle = setTimeout(() => {
      for (const { agent, command } of asked) {
        list(agent.id, cwd, command).then(
          (listed) => answer(agent.id, { state: "listed", ...sessionList(listed) }),
          (why: unknown) => answer(agent.id, { state: "refused", why }),
        );
      }
    }, SETTLE_MS);
  }

  #groups(filter: string): ShownGroup[] {
    return folderGroups({
      groups: offeredGroups({
        recent: this.recentFolders,
        sources: this._sourceGroups,
        sessions: this._agentFolders,
      }),
      completions: this._completions,
      typed: filter,
      edited: filter.trim() !== "",
      home: this.home,
    });
  }

  /** Chooses the folder picked; one that completes a path goes on into it. */
  #pickFolder(folder: FolderSuggestion): void {
    this.#set({ cwd: folder.path });
    if (folder.completion) this._filter = folder.path;
  }

  #filterInput(value: string): void {
    this._filter = value;
    const chosen = filteredChoice(this.#groups(value), value);
    if (chosen !== null) this.#set({ cwd: chosen });
  }

  #filterKeydown(e: KeyboardEvent, rows: FolderSuggestion[]): void {
    const current = activeFolder(rows, this._fields.cwd, this.home);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (rows.length === 0) return;
      e.preventDefault();
      const next = rows[nextSuggestion(current, e.key === "ArrowDown" ? 1 : -1, rows.length)];
      if (next) this.#set({ cwd: next.path });
    } else if (e.key === "Enter") {
      const row = rows[current];
      // Enter on a completion goes on into it, as a shell completes a path;
      // anywhere else it starts the new session.
      if (row?.completion && row.path !== this._filter) {
        e.preventDefault();
        this.#pickFolder(row);
      }
    } else if (e.key === "Escape" && this._filter) {
      e.preventDefault();
      e.stopPropagation();
      this._filter = "";
    }
  }

  #chooseAgent(id: string): void {
    this.#agentPicked = true;
    this.#set({ agent: id });
  }

  #chipKeydown(e: KeyboardEvent, index: number): void {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = nextSuggestion(index, step, this.agents.length);
    const agent = this.agents[next];
    if (!agent) return;
    this.#chooseAgent(agent.id);
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLButtonElement>(`#agent-${next}`)?.focus(),
    );
  }

  #set(fields: Partial<StartFields>): void {
    this._fields = { ...this._fields, ...fields };
    this._shown = null;
  }

  /** Starts a new session as the form is filled in, or `session`; or says what is missing. */
  #start(session: SessionPick | null): void {
    if (this.starting) return;
    const { choice, problem } = startChoice(this.agents, this._fields, session);
    this._shown = problem;
    if (!choice) return;
    this.dispatchEvent(
      new CustomEvent<StartChoice>("start", { detail: choice, bubbles: true, composed: true }),
    );
  }

  /** Starts a new session of the chosen agent in the chosen folder, or says what is missing. */
  submit(): void {
    this.#start(null);
  }

  #act(row: SessionRow, action: SessionAction): void {
    const pick = { agent: row.agent.id, id: row.session.id, fork: action === "fork" };
    if (action === "show") {
      const { choice } = startChoice(this.agents, this._fields, pick);
      if (choice) this.showSession?.(choice);
      return;
    }
    this.#start(pick);
  }

  async #choose(): Promise<void> {
    let folder: string | null | undefined;
    try {
      folder = await this.pickFolder?.(this._fields.cwd);
    } catch (refused) {
      this._shown = chatError(refused).summary;
      return;
    }
    if (folder) {
      this._filter = "";
      this.#set({ cwd: folder });
    }
  }

  #folderPane(groups: ShownGroup[], rows: FolderSuggestion[], active: number): TemplateResult {
    const chosen = this.agents.find((a) => a.id === this._fields.agent);
    const agentLabel = (id: string | null) =>
      id ? (this.agents.find((a) => a.id === id)?.label ?? id) : "";
    const count = folderSessionCount(this._listings);
    let index = 0;
    const option = (f: FolderSuggestion) => {
      const i = index++;
      const named = !f.completion && f.name !== folderName(f.path);
      const by = f.description ?? agentLabel(f.agent);
      return html`<button
        type="button"
        id="folder-${i}"
        role="option"
        tabindex="-1"
        class="folder ${f.completion ? "completion" : ""} ${i === active ? "active" : ""}"
        aria-selected=${i === active ? "true" : "false"}
        title=${f.path}
        @mousedown=${(e: Event) => e.preventDefault()}
        @click=${() => this.#pickFolder(f)}
      >
        <span class="name">${f.name}</span>
        <span class="parent">${named ? homePath(f.path, this.home) : folderParent(f.path, this.home)}</span>
        ${by ? html`<span class="by">${by}</span>` : nothing}
        ${i === active && count ? html`<span class="count" aria-label="${count} sessions">${count}</span>` : nothing}
      </button>`;
    };
    return html`<section class="folders">
      <label for="filter" class="eyebrow">Folder</label>
      <input
        id="filter"
        name="filter"
        placeholder="Filter, or type a path"
        spellcheck="false"
        autocomplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls="folders"
        aria-activedescendant=${active >= 0 ? `folder-${active}` : nothing}
        .value=${this._filter}
        @input=${(e: Event) => this.#filterInput((e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => this.#filterKeydown(e, rows)}
      />
      <div id="folders" class="list" role="listbox" aria-label="Folders">
        ${groups.map((g) => {
          const title = groupTitle(g.source, chosen?.label ?? "the agent");
          return html`<div
            class="group ${g.source.kind} ${g.failure ? "failed" : ""}"
            role="group"
            aria-label=${g.failure ? `${title}: failed, ${g.failure}` : title}
          >
            <div class="heading" aria-hidden="true">${title}</div>
            ${g.folders.map(option)}
            ${
              g.failure
                ? html`<div class="failure" aria-hidden="true">
                    <span class="mark">Failed</span>
                    <span class="line">${g.failure}</span>
                  </div>`
                : nothing
            }
          </div>`;
        })}
        ${
          rows.length === 0 && this._filter.trim()
            ? html`<p class="empty">${isPath(this._filter) ? "No folder inside it" : "No folder matches"}</p>`
            : nothing
        }
      </div>
      ${
        this.pickFolder
          ? html`<button type="button" class="choose" @click=${() => void this.#choose()}>
              Choose a folder…
            </button>`
          : nothing
      }
    </section>`;
  }

  #agentBox(): TemplateResult {
    const agent = this.agents.find((a) => a.id === this._fields.agent);
    const problem = this._shown ?? this.problem;
    const error = problem ? startError(problem) : null;
    const defaults = agent ? (agent.description ?? agentKind(agent)) : null;
    return html`<div class="box">
      ${
        this.agents.length === 0
          ? html`<p class="none">No agent to start: set one up in Settings, under Agents.</p>`
          : html`<div class="agents" role="radiogroup" aria-labelledby="agents-label">
              <span id="agents-label" class="label">Agent</span>
              ${this.agents.map((a, i) => {
                const checked = a.id === agent?.id;
                const count = sessionCount(this._listings.get(a.id));
                return html`<button
                  type="button"
                  role="radio"
                  id="agent-${i}"
                  class="agent ${checked ? "chosen" : ""}"
                  aria-checked=${checked ? "true" : "false"}
                  tabindex=${checked || (!agent && i === 0) ? "0" : "-1"}
                  @click=${() => this.#chooseAgent(a.id)}
                  @keydown=${(e: KeyboardEvent) => this.#chipKeydown(e, i)}
                >
                  <span class="name">${a.label}</span>
                  ${count ? html`<span class="count" aria-label=", ${count} sessions here">${count}</span>` : nothing}
                </button>`;
              })}
            </div>`
      }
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
      <div class="go">
        <span class="defaults">${defaults ?? ""}</span>
        <button type="submit" class="start" ?disabled=${this.starting}>
          ${this.starting ? "Starting…" : "New session"}
        </button>
      </div>
      ${error ? html`<p class="problem" role="alert">${error.summary}</p>` : nothing}
      ${error ? this.#errorDetails(error) : nothing}
    </div>`;
  }

  #errorDetails(error: ChatError): TemplateResult | typeof nothing {
    if (error.code === null && error.data === null) return nothing;
    return html`<details class="error-details">
      <summary>Error details</summary>
      <pre>${errorDetails(error)}</pre>
    </details>`;
  }

  #sessionRow(row: SessionRow, now: number): TemplateResult {
    const { session } = row;
    const when = ago(session.updatedAt, now);
    const meta = session.open
      ? html`<span class="open">Open in another window</span>`
      : session.live
        ? html`<span class="warning"
            >Changed ${when || "moments ago"} and may still be running elsewhere, as in a terminal</span
          >`
        : row.named && !session.updatedAt
          ? html`<span>The session this window was opened for</span>`
          : when;
    return html`<li
      class="session ${session.live ? "live" : ""} ${row.named ? "named" : ""}"
      aria-current=${row.named ? "true" : nothing}
    >
      <div class="what">
        <span class="title ${session.title ? "" : "untitled"}">${session.title || "Untitled"}</span>
        <span class="meta">
          <span class="owner">${row.agent.label}</span>
          <span class="when">${meta}</span>
          <span class="id">${shortId(session.id)}</span>
        </span>
      </div>
      <div class="actions">
        ${row.actions.map(
          (action, i) => html`<button
            type="button"
            class="act ${action} ${i === 0 && action === "fork" ? "primary" : ""}"
            ?disabled=${this.starting}
            title=${
              session.live && action === "continue"
                ? "Only once it has stopped where it was running: continuing it in two places at once corrupts it"
                : nothing
            }
            aria-label="${ACTION_LABELS[action]}: ${session.title || "Untitled"}, ${row.agent.label}"
            @click=${() => this.#act(row, action)}
          >
            ${ACTION_LABELS[action]}
          </button>`,
        )}
      </div>
    </li>`;
  }

  #sessions(): TemplateResult | typeof nothing {
    if (!this._fields.cwd.trim() || (this._listings.size === 0 && !this.#named)) return nothing;
    const rows = sessionRows(this.agents, this._listings, this.#named, Boolean(this.showSession));
    const refused = refusals(this.agents, this._listings);
    const asking = [...this._listings.values()].some((l) => l.state === "asking");
    const now = Date.now();
    return html`<section
      class="here" aria-labelledby="sessions-title" aria-busy=${asking ? "true" : "false"}>
      <h2 id="sessions-title" class="eyebrow">Sessions here</h2>
      ${
        rows.length > 0
          ? html`<ul class="rows">
              ${rows.map((row) => this.#sessionRow(row, now))}
            </ul>`
          : html`<p class="empty">
              ${asking ? "Looking for sessions…" : "No sessions in this folder yet."}
            </p>`
      }
      ${refused.map(({ agent, why }) => {
        const error = chatError(why);
        return html`<div class="failure">
            <span class="mark">Failed</span>
            <span class="line">${agent.label}: ${error.summary}</span>
            ${this.#errorDetails(error)}
          </div>`;
      })}
    </section>`;
  }

  protected override render(): TemplateResult {
    const groups = this.#groups(this._filter);
    const rows = groups.flatMap((g) => g.folders);
    const active = activeFolder(rows, this._fields.cwd, this.home);
    const shown = rows[active];
    const heading = folderHeading(
      this._fields.cwd,
      this.home,
      shown && !shown.completion ? shown.name : null,
    );
    return html`<form
      @submit=${(e: Event) => {
        e.preventDefault();
        this.submit();
      }}
    >
      ${this.#folderPane(groups, rows, active)}
      <section class="detail" aria-label="New session">
        <header>
          <h1>${heading?.name ?? "Choose a folder"}</h1>
          <p class="path">${heading?.path ?? "Pick one on the left, or type its path."}</p>
        </header>
        ${this.#agentBox()} ${this.#sessions()}
        <p class="keys" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> folder</span>
          <span><kbd>Tab</kbd> agent</span>
          <span><kbd>↵</kbd> new session</span>
        </p>
      </section>
    </form>`;
  }

  static override styles = [
    chatTokens,
    css`
      :host {
        display: block;
        container-type: inline-size;
        height: 100%;
        overflow-y: auto;
        background: var(--ground);
        color: var(--text);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
      }
      form {
        display: grid;
        grid-template-columns: calc(300 * var(--px)) minmax(0, 1fr);
        height: 100%;
        min-height: 100%;
      }
      button {
        font: inherit;
        cursor: pointer;
      }
      button:focus-visible,
      input:focus-visible {
        outline: 2px solid var(--run);
        outline-offset: 1px;
      }
      .eyebrow {
        margin: 0;
        color: var(--text-3);
        font-size: calc(11 * var(--px));
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      input {
        min-width: 0;
        height: calc(32 * var(--px));
        padding: 0 calc(10 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(7 * var(--px));
        background: var(--panel);
        color: var(--text);
        font: calc(13 * var(--px)) var(--sans);
      }
      input::placeholder {
        color: var(--text-4);
      }

      .folders {
        display: flex;
        flex-direction: column;
        gap: calc(8 * var(--px));
        min-height: 0;
        padding: calc(16 * var(--px)) calc(10 * var(--px));
        border-right: 1px solid var(--line);
              }
      .folders > .eyebrow {
        padding: 0 calc(8 * var(--px));
      }
      .folders > input {
        margin: 0 calc(4 * var(--px));
      }
      .list {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: calc(6 * var(--px));
      }
      .group {
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .heading {
        padding: calc(6 * var(--px)) calc(8 * var(--px)) calc(2 * var(--px));
        color: var(--text-3);
        font-size: calc(11 * var(--px));
      }
      .group.command .heading {
        font-family: var(--mono);
      }
      .folder {
        display: flex;
        align-items: baseline;
        gap: calc(8 * var(--px));
        width: 100%;
        padding: calc(6 * var(--px)) calc(10 * var(--px));
        border: 0;
        border-radius: calc(6 * var(--px));
        background: transparent;
        color: var(--text-2);
        text-align: left;
      }
      .folder:hover {
        background: var(--raised);
      }
      .folder.active {
        background: var(--run-tint);
        color: var(--text);
      }
      .folder .name {
        flex: none;
        max-width: 60%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text);
        font-weight: 500;
      }
      .folder .parent {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .folder .by,
      .folder .count {
        flex: none;
        max-width: 35%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text-4);
        font-size: calc(11 * var(--px));
      }
      .folder.completion .name {
        font-family: var(--mono);
        font-weight: 400;
      }
      .failure {
        display: flex;
        align-items: baseline;
        gap: calc(8 * var(--px));
        margin: 0;
        padding: calc(3 * var(--px)) calc(10 * var(--px)) calc(5 * var(--px));
        font-size: calc(12 * var(--px));
      }
      .failure .mark {
        flex: none;
        padding: 0 calc(6 * var(--px));
        border-radius: calc(4 * var(--px));
        background: var(--fail-tint);
        color: var(--fail);
        font-weight: 600;
      }
      .failure .line {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text-2);
        font-family: var(--mono);
      }
      .empty {
        margin: 0;
        padding: calc(12 * var(--px));
        color: var(--text-3);
        text-align: center;
      }
      .choose {
        margin: 0 calc(4 * var(--px));
        padding: calc(7 * var(--px)) calc(10 * var(--px));
        border: 1px dashed var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: transparent;
        color: var(--text-2);
        text-align: left;
      }
      .choose:hover {
        background: var(--raised);
        color: var(--text);
      }

      .detail {
        display: flex;
        flex-direction: column;
        gap: calc(16 * var(--px));
        min-width: 0;
        min-height: 0;
        overflow-y: auto;
        padding: calc(24 * var(--px)) calc(28 * var(--px));
      }
      header h1 {
        margin: 0;
        overflow-wrap: anywhere;
        font-size: calc(20 * var(--px));
        font-weight: 600;
      }
      header .path {
        margin: 0;
        overflow-wrap: anywhere;
        color: var(--text-3);
        font: calc(12 * var(--px)) var(--mono);
      }
      .box {
        display: flex;
        flex-direction: column;
        gap: calc(12 * var(--px));
        padding: calc(14 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(10 * var(--px));
        background: var(--panel);
      }
      .agents {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: calc(6 * var(--px));
      }
      .agents .label {
        margin-right: calc(4 * var(--px));
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .agent {
        display: inline-flex;
        flex: none;
        white-space: nowrap;
        align-items: center;
        gap: calc(6 * var(--px));
        padding: calc(4 * var(--px)) calc(12 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: 999px;
        background: transparent;
        color: var(--text-2);
      }
      .agent:hover {
        background: var(--raised);
        color: var(--text);
      }
      .agent.chosen {
        border-color: var(--run);
        background: var(--run-tint);
        color: var(--text);
      }
      .agent .count {
        min-width: calc(16 * var(--px));
        padding: 0 calc(5 * var(--px));
        border-radius: 999px;
        background: var(--raised);
        color: var(--text-3);
        font-size: calc(11 * var(--px));
        text-align: center;
      }
      .none {
        margin: 0;
        padding: calc(10 * var(--px)) calc(12 * var(--px));
        border: 1px dashed var(--line-strong);
        border-radius: calc(8 * var(--px));
        color: var(--text-3);
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: calc(4 * var(--px));
      }
      .field > span {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .field input {
        font-family: var(--mono);
      }
      .go {
        display: flex;
        align-items: center;
        gap: calc(12 * var(--px));
      }
      .defaults {
        flex: 1;
        min-width: 0;
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .start {
        flex: none;
        padding: calc(7 * var(--px)) calc(18 * var(--px));
        border: none;
        border-radius: calc(7 * var(--px));
        background: var(--run);
        color: white;
        font-weight: 600;
      }
      .start:disabled {
        opacity: 0.6;
        cursor: default;
      }
      .problem {
        margin: 0;
        color: var(--fail);
      }

      .error-details {
        min-width: 0;
        color: var(--fail);
      }
      .error-details summary {
        cursor: pointer;
      }
      .error-details pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: inherit;
        user-select: text;
      }

      .here {
        display: flex;
        flex-direction: column;
        gap: calc(8 * var(--px));
      }
      .rows {
        margin: 0;
        padding: 0;
        list-style: none;
        border: 1px solid var(--line-strong);
        border-radius: calc(10 * var(--px));
        overflow: hidden;
      }
      .session {
        position: relative;
        display: flex;
        align-items: center;
        gap: calc(12 * var(--px));
        padding: calc(10 * var(--px)) calc(14 * var(--px));
      }
      .session + .session {
        border-top: 1px solid var(--line);
      }
      .session.named {
        background: var(--run-tint-soft);
      }
      /* Inset past the radius of the list that clips the rows, so the bar never bends round a corner. */
      .session.named::before {
        content: "";
        position: absolute;
        top: calc(12 * var(--px));
        bottom: calc(12 * var(--px));
        left: calc(4 * var(--px));
        width: calc(3 * var(--px));
        border-radius: calc(2 * var(--px));
        background: var(--run);
      }
      .session .what {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
      }
      .session .title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: calc(14 * var(--px));
      }
      .session .title.untitled {
        color: var(--text-3);
        font-style: italic;
      }
      .session .meta {
        display: flex;
        flex-wrap: wrap;
        gap: 0 calc(8 * var(--px));
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .session .owner {
        color: var(--text-2);
      }
      .session .open {
        color: var(--run);
      }
      .session .warning {
        color: var(--wait);
      }
      .session .id {
        color: var(--text-4);
        font-family: var(--mono);
      }
      .session.live .id {
        display: none;
      }
      .actions {
        display: flex;
        flex: none;
        gap: calc(6 * var(--px));
      }
      .act {
        padding: calc(5 * var(--px)) calc(10 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: transparent;
        color: var(--text-2);
        font-size: calc(12 * var(--px));
        white-space: nowrap;
      }
      .act:hover {
        background: var(--raised);
        color: var(--text);
      }
      .act.primary {
        border-color: var(--run);
        background: var(--run-tint);
        color: var(--text);
      }
      .act:disabled {
        opacity: 0.6;
        cursor: default;
      }
      .here .empty {
        border: 1px dashed var(--line-strong);
        border-radius: calc(10 * var(--px));
      }
      .here .failure {
        padding: 0;
        flex-wrap: wrap;
      }
      .failure .error-details {
        flex-basis: 100%;
      }
      .keys {
        display: flex;
        flex-wrap: wrap;
        gap: calc(16 * var(--px));
        margin: auto 0 0;
        color: var(--text-4);
        font-size: calc(12 * var(--px));
      }
      kbd {
        margin-right: calc(2 * var(--px));
        font: inherit;
      }

      @container (max-width: 640px) {
        form {
          grid-template-columns: minmax(0, 1fr);
          height: auto;
        }
        .folders {
          border-right: none;
          border-bottom: 1px solid var(--line);
        }
        .list {
          max-height: calc(240 * var(--px));
        }
        .detail {
          overflow: visible;
          padding: calc(20 * var(--px)) calc(16 * var(--px));
        }
        .session {
          flex-wrap: wrap;
        }
        .keys {
          display: none;
        }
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
